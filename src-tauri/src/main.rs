// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ai_engine;
mod database;
mod document;
mod report_pdf;

use database::{Clause, Subclause, AuditInfo};
use std::sync::Mutex;
use tauri::{Manager, State};

struct AppState {
    db: Mutex<rusqlite::Connection>,
    ai: ai_engine::AiState,
    /// Currently selected model file path
    model_path: Mutex<String>,
}

#[tauri::command]
fn get_clauses(state: State<AppState>) -> Result<Vec<Clause>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Failed to lock db".to_string())?;
    database::get_all_clauses(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn update_clause_status(
    state: State<AppState>,
    id: i32,
    status: String,
    notes: String,
    evidence_path: Option<String>,
) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Failed to lock db".to_string())?;
    let clause = Clause {
        id,
        clause_number: "".to_string(),
        title: "".to_string(),
        description: None,
        status,
        notes,
        evidence_path,
    };
    database::update_clause(&conn, &clause).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_subclauses(state: State<AppState>) -> Result<Vec<Subclause>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Failed to lock db".to_string())?;
    database::get_all_subclauses(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn update_subclause_status(
    state: State<AppState>,
    id: i32,
    status: String,
    notes: String,
    evidence_path: Option<String>,
) -> Result<(), String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Failed to lock db".to_string())?;
    database::update_subclause(&conn, id, &status, &notes, &evidence_path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn analyze_evidence(
    state: State<'_, AppState>,
    evidence_path: String,
    clause_title: String,
    criteria: String,
) -> Result<String, String> {
    // Extract text from PDF or DOCX
    let mut text = document::extract_text(&evidence_path)?;

    // Truncate text to avoid context limit issues
    if text.len() > 3000 {
        text.truncate(3000);
    }

    // Use the configured model path
    let model_path = state
        .model_path
        .lock()
        .map_err(|_| "Failed to lock model_path".to_string())?
        .clone();

    if model_path.is_empty() {
        return Err("Nenhum modelo selecionado. Configure o modelo na aba de Configurações.".to_string());
    }

    state.ai.load_model(&model_path).map_err(|e| format!("Falha ao carregar modelo: {}. Verifique se o arquivo .gguf está na pasta 'models/'.", e))?;

    let prompt = format!(
        "Você é um auditor líder certificado em ISO 22301:2019 (Sistema de Gestão de Continuidade de Negócios).\n\
         Avalie o DOCUMENTO DE EVIDÊNCIA abaixo EXCLUSIVAMENTE em relação ao requisito específico desta subcláusula. \
         Não avalie outros requisitos da norma — concentre-se apenas no critério apresentado.\n\n\
         SUBCLÁUSULA AUDITADA: {clause_title}\n\n\
         CRITÉRIO DE AVALIAÇÃO (requisito da ISO 22301:2019 para ESTA subcláusula):\n\
         {criteria}\n\n\
         TEXTO DO DOCUMENTO DE EVIDÊNCIA:\n\
         {text}\n\n\
         Com base APENAS no critério acima, produza uma avaliação de auditoria estruturada em português, contendo:\n\
         1. REQUISITOS ATENDIDOS: o que a evidência cumpre do critério e por quê.\n\
         2. LACUNAS / NÃO ATENDIDO: o que está faltando ou incompleto em relação ao critério.\n\
         3. VEREDICTO FINAL: escolha exatamente uma das opções a seguir:\n\
            - \"Conforme\" (atende plenamente ao critério desta subcláusula);\n\
            - \"Oportunidade de Melhoria\" (atende parcialmente, com lacunas);\n\
            - \"Não Conforme\" (não atende ao critério).\n\n\
         AVALIAÇÃO DA AUDITORIA:"
    );

    // Run inference
    state.ai.generate_response(&prompt)
}

/// Returns the currently selected model path.
#[tauri::command]
fn get_model_path(state: State<AppState>) -> Result<String, String> {
    state
        .model_path
        .lock()
        .map(|p| p.clone())
        .map_err(|_| "Failed to lock model_path".to_string())
}

/// Persists the selected model path and unloads any currently loaded model so
/// the next call to analyze_evidence reloads with the new file.
#[tauri::command]
fn set_model_path(state: State<AppState>, path: String) -> Result<(), String> {
    // Update path
    {
        let mut p = state
            .model_path
            .lock()
            .map_err(|_| "Failed to lock model_path".to_string())?;
        *p = path;
    }
    // Unload current model so next inference uses the new one
    let mut model_lock = state
        .ai
        .model
        .lock()
        .map_err(|_| "Failed to lock model".to_string())?;
    *model_lock = None;
    Ok(())
}

/// Lists all .gguf files found in the `models/` directory next to the binary.
#[tauri::command]
fn list_gguf_models() -> Result<Vec<String>, String> {
    let models_dir = std::path::Path::new("models");
    if !models_dir.exists() {
        return Ok(vec![]);
    }
    let entries = std::fs::read_dir(models_dir).map_err(|e| e.to_string())?;
    let mut models = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) == Some("gguf") {
            if let Some(s) = path.to_str() {
                models.push(s.to_string());
            }
        }
    }
    models.sort();
    Ok(models)
}

/// Returns the audit info metadata stored in the DB.
#[tauri::command]
fn get_audit_info(state: State<AppState>) -> Result<AuditInfo, String> {
    let conn = state.db.lock().map_err(|_| "Failed to lock db".to_string())?;
    database::get_audit_info(&conn).map_err(|e| e.to_string())
}

/// Saves audit info metadata to the DB.
#[tauri::command]
fn save_audit_info(state: State<AppState>, info: AuditInfo) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Failed to lock db".to_string())?;
    database::save_audit_info(&conn, &info).map_err(|e| e.to_string())
}

/// Imports data from the "Checklist" sheet of an .xlsx file into the subclauses table.
#[tauri::command]
fn import_excel(state: State<AppState>, file_path: String) -> Result<String, String> {
    let conn = state.db.lock().map_err(|_| "Failed to lock db".to_string())?;
    let result = database::import_excel_data(&conn, &file_path)?;
    Ok(format!(
        "{} subcláusulas atualizadas, {} linhas ignoradas.",
        result.updated, result.skipped
    ))
}

/// Generates a styled PDF audit report and writes it to `output_path`.
#[tauri::command]
fn generate_report(state: State<AppState>, output_path: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Failed to lock db".to_string())?;
    let info       = database::get_audit_info(&conn).map_err(|e| e.to_string())?;
    let clauses    = database::get_all_clauses(&conn).map_err(|e| e.to_string())?;
    let subclauses = database::get_all_subclauses(&conn).map_err(|e| e.to_string())?;
    drop(conn);
    report_pdf::generate(&info, &clauses, &subclauses, &output_path)
}

fn main() {
    let ai_state = match ai_engine::AiState::new() {
        Ok(s) => s,
        Err(e) => {
            eprintln!("Failed to initialize AI engine: {}", e);
            // We can panic or continue. Let's panic for clear error.
            panic!("AI Engine init failed: {}", e);
        }
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // Setup DB path in AppData
            let app_data_dir = app
                .path()
                .app_data_dir()
                .expect("Failed to get app data dir");
            std::fs::create_dir_all(&app_data_dir).expect("Failed to create app data dir");
            let db_path = app_data_dir.join("iso22301.sqlite");

            let conn = database::initialize_database(db_path.to_str().unwrap())
                .expect("Failed to init DB");

            app.manage(AppState {
                db: Mutex::new(conn),
                ai: ai_state,
                model_path: Mutex::new(String::new()),
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_clauses,
            update_clause_status,
            get_subclauses,
            update_subclause_status,
            analyze_evidence,
            get_model_path,
            set_model_path,
            list_gguf_models,
            get_audit_info,
            save_audit_info,
            generate_report,
            import_excel
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
