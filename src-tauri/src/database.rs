use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};
use calamine::{open_workbook, Data, Reader, Xlsx};

#[derive(Serialize, Deserialize, Debug)]
pub struct Clause {
    pub id: i32,
    pub clause_number: String,
    pub title: String,
    pub description: Option<String>,
    pub status: String,
    pub notes: String,
    pub evidence_path: Option<String>,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct Subclause {
    pub id: i32,
    /// Parent clause number, e.g. "4"
    pub clause_number: String,
    /// Subclause number, e.g. "4.1"
    pub subclause_number: String,
    /// ISO 22301:2019 evaluation criterion for this subclause
    pub criterion: String,
    pub status: String,
    pub notes: String,
    pub evidence_path: Option<String>,
}

#[derive(Serialize, Deserialize, Debug, Default, Clone)]
pub struct AuditInfo {
    pub company_name: String,
    pub cnpj: String,
    pub auditor_name: String,
    pub audit_date: String,
    pub audit_scope: String,
    pub audit_objective: String,
    pub general_conclusion: String,
    pub responsible_contact: String,
    pub audit_location: String,
}

pub fn initialize_database(db_path: &str) -> Result<Connection> {
    let conn = Connection::open(db_path)?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS clauses (
            id INTEGER PRIMARY KEY,
            clause_number TEXT NOT NULL UNIQUE,
            title TEXT NOT NULL,
            description TEXT,
            status TEXT DEFAULT 'Pendente',
            notes TEXT DEFAULT '',
            evidence_path TEXT
        )",
        [],
    )?;

    // Subclauses: each ISO 22301 subsection (4.1, 4.2, ...) is an independent
    // auditable unit with its own status, notes and evidence.
    conn.execute(
        "CREATE TABLE IF NOT EXISTS subclauses (
            id INTEGER PRIMARY KEY,
            clause_number TEXT NOT NULL,
            subclause_number TEXT NOT NULL UNIQUE,
            criterion TEXT NOT NULL,
            status TEXT DEFAULT 'Pendente',
            notes TEXT DEFAULT '',
            evidence_path TEXT
        )",
        [],
    )?;

    // Key-value table for audit metadata
    conn.execute(
        "CREATE TABLE IF NOT EXISTS audit_info (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL DEFAULT ''
        )",
        [],
    )?;

    // Populate default ISO 22301 clauses if table is empty
    let count: i32 = {
        let mut stmt = conn.prepare("SELECT COUNT(*) FROM clauses")?;
        stmt.query_row([], |row| row.get(0))?
    };

    if count == 0 {
        let initial_clauses = vec![
            ("4", "Contexto da Organização", "Compreender a organização e seu contexto, necessidades das partes interessadas e escopo do SGCN."),
            ("5", "Liderança", "Comprometimento da direção, política de continuidade de negócios e papéis organizacionais."),
            ("6", "Planejamento", "Ações para abordar riscos e oportunidades e objetivos de continuidade de negócios."),
            ("7", "Apoio", "Recursos, competência, conscientização, comunicação e informação documentada."),
            ("8", "Operação", "BIA (Análise de Impacto), avaliação de riscos, estratégia de continuidade e planos de resposta a incidentes."),
            ("9", "Avaliação de Desempenho", "Monitoramento, medição, análise, auditoria interna e análise crítica pela direção."),
            ("10", "Melhoria", "Não conformidade e ação corretiva, e melhoria contínua."),
        ];

        for (num, title, desc) in initial_clauses {
            conn.execute(
                "INSERT INTO clauses (clause_number, title, description, status) VALUES (?1, ?2, ?3, 'Pendente')",
                params![num, title, desc],
            )?;
        }
    }

    // Populate default ISO 22301 subclauses if table is empty
    let sub_count: i32 = {
        let mut stmt = conn.prepare("SELECT COUNT(*) FROM subclauses")?;
        stmt.query_row([], |row| row.get(0))?
    };

    if sub_count == 0 {
        for (clause, sub, criterion) in default_subclauses() {
            conn.execute(
                "INSERT INTO subclauses (clause_number, subclause_number, criterion, status) VALUES (?1, ?2, ?3, 'Pendente')",
                params![clause, sub, criterion],
            )?;
        }
    }

    Ok(conn)
}

/// ISO 22301:2019 subclause evaluation criteria (clauses 4 through 10).
fn default_subclauses() -> Vec<(&'static str, &'static str, &'static str)> {
    vec![
        ("4", "4.1", "A organização identificou e documentou os fatores internos e externos relevantes que afetam sua capacidade de atingir os objetivos do SGCN (partes interessadas, regulamentações, ambiente político, econômico e tecnológico)."),
        ("4", "4.2", "As necessidades e expectativas das partes interessadas pertinentes foram determinadas e revisadas periodicamente, incluindo requisitos legais, regulamentares e contratuais."),
        ("4", "4.3", "O escopo do SGCN está claramente definido e documentado, incluindo as fronteiras, locais, ativos, tecnologias e atividades abrangidas, com justificativa para exclusões."),
        ("4", "4.4", "A organização estabeleceu, implementou, mantém e melhora continuamente o SGCN conforme os requisitos da ISO 22301:2019."),
        ("5", "5.1", "A alta direção demonstra liderança e comprometimento com o SGCN: definindo política, garantindo recursos, promovendo melhoria contínua e integrando o SGCN aos processos de negócio."),
        ("5", "5.2", "A política de continuidade de negócios está documentada, é adequada ao propósito da organização, inclui objetivos, e é comunicada, disponível e revisada periodicamente."),
        ("5", "5.3", "Papéis, responsabilidades e autoridades relevantes para o SGCN foram atribuídos, comunicados e compreendidos em toda a organização."),
        ("6", "6.1", "A organização determinou riscos e oportunidades que precisam ser abordados para garantir que o SGCN alcance seus resultados, com ações planejadas e integradas ao SGCN."),
        ("6", "6.2", "Os objetivos de continuidade de negócios estão estabelecidos, são mensuráveis, consistentes com a política, monitorados, comunicados e atualizados conforme necessário."),
        ("7", "7.1", "A organização determinou e forneceu os recursos necessários (humanos, infraestrutura, tecnologia, financeiros) para o estabelecimento, implementação, manutenção e melhoria contínua do SGCN."),
        ("7", "7.2", "A organização determinou a competência necessária, assegurou que as pessoas são competentes com base em educação, treinamento ou experiência, e mantém evidências documentadas."),
        ("7", "7.3", "As pessoas que trabalham sob o controle da organização estão conscientes da política de BC, sua contribuição para a eficácia do SGCN e as implicações do não atendimento."),
        ("7", "7.4", "A organização determinou as comunicações internas e externas relevantes para o SGCN: o quê, quando, com quem, como comunicar e quem é responsável."),
        ("7", "7.5", "A informação documentada exigida pela norma e necessária para a eficácia do SGCN está disponível, protegida, controlada, retida e eliminada conforme procedimentos definidos."),
        ("8", "8.1", "A organização planejou, implementou, controlou e revisou os processos necessários para cumprir os requisitos do SGCN, mantendo informação documentada para demonstrar conformidade."),
        ("8", "8.2", "Foi realizada a Análise de Impacto nos Negócios (BIA) para identificar atividades críticas, RTO, RPO, dependências e impactos da interrupção. A avaliação de riscos identificou, analisou e tratou os riscos relevantes."),
        ("8", "8.3", "Estratégias e soluções de continuidade foram selecionadas com base nos resultados da BIA e da avaliação de riscos, considerando custo-benefício, viabilidade e alinhamento com os requisitos da organização."),
        ("8", "8.4", "Planos de continuidade de negócios documentados foram desenvolvidos e implementados, incluindo: procedimentos de ativação, papéis e responsabilidades, comunicação interna/externa, ações de resposta e recuperação."),
        ("8", "8.5", "O programa de exercícios e testes do SGCN foi implementado, com objetivos definidos, frequência adequada, resultados documentados e lições aprendidas utilizadas para melhoria."),
        ("8", "8.6", "A documentação do SGCN é avaliada periodicamente para garantir que permanece precisa, atualizada e reflete a capacidade real de continuidade da organização."),
        ("9", "9.1", "A organização definiu o que monitorar e medir, os métodos de análise e avaliação, quando e quem realiza o monitoramento, e quando os resultados serão analisados e comunicados."),
        ("9", "9.2", "Auditorias internas do SGCN são realizadas em intervalos planejados, por auditores imparciais, com programa documentado, resultados reportados à direção e ações corretivas tomadas."),
        ("9", "9.3", "A alta direção realiza análise crítica do SGCN em intervalos planejados, considerando: status de ações anteriores, mudanças no contexto, desempenho, oportunidades de melhoria e recursos."),
        ("10", "10.1", "Quando ocorre uma não conformidade, a organização reage, avalia a necessidade de ação corretiva para eliminar as causas, implementa ações e verifica sua eficácia. Informação documentada é mantida como evidência."),
        ("10", "10.2", "A organização melhora continuamente a pertinência, adequação e eficácia do SGCN, utilizando os resultados de auditorias, análises críticas, exercícios, incidentes e lições aprendidas."),
    ]
}

pub fn get_all_clauses(conn: &Connection) -> Result<Vec<Clause>> {
    let mut stmt = conn.prepare("SELECT id, clause_number, title, description, status, notes, evidence_path FROM clauses ORDER BY CAST(clause_number AS INTEGER)")?;
    let clause_iter = stmt.query_map([], |row| {
        Ok(Clause {
            id: row.get(0)?,
            clause_number: row.get(1)?,
            title: row.get(2)?,
            description: row.get(3)?,
            status: row.get(4)?,
            notes: row.get(5)?,
            evidence_path: row.get(6)?,
        })
    })?;

    let mut clauses = Vec::new();
    for clause in clause_iter {
        clauses.push(clause?);
    }
    Ok(clauses)
}

pub fn update_clause(conn: &Connection, clause: &Clause) -> Result<()> {
    conn.execute(
        "UPDATE clauses SET status = ?1, notes = ?2, evidence_path = ?3 WHERE id = ?4",
        params![clause.status, clause.notes, clause.evidence_path, clause.id],
    )?;
    Ok(())
}

pub fn get_all_subclauses(conn: &Connection) -> Result<Vec<Subclause>> {
    let mut stmt = conn.prepare(
        "SELECT id, clause_number, subclause_number, criterion, status, notes, evidence_path \
         FROM subclauses \
         ORDER BY CAST(clause_number AS INTEGER), \
                  CAST(SUBSTR(subclause_number, INSTR(subclause_number, '.') + 1) AS INTEGER)",
    )?;
    let iter = stmt.query_map([], |row| {
        Ok(Subclause {
            id: row.get(0)?,
            clause_number: row.get(1)?,
            subclause_number: row.get(2)?,
            criterion: row.get(3)?,
            status: row.get(4)?,
            notes: row.get(5)?,
            evidence_path: row.get(6)?,
        })
    })?;

    let mut subclauses = Vec::new();
    for s in iter {
        subclauses.push(s?);
    }
    Ok(subclauses)
}

pub fn update_subclause(
    conn: &Connection,
    id: i32,
    status: &str,
    notes: &str,
    evidence_path: &Option<String>,
) -> Result<()> {
    conn.execute(
        "UPDATE subclauses SET status = ?1, notes = ?2, evidence_path = ?3 WHERE id = ?4",
        params![status, notes, evidence_path, id],
    )?;
    Ok(())
}

/// Loads all audit metadata fields from the key-value store.
pub fn get_audit_info(conn: &Connection) -> Result<AuditInfo> {
    // Returns an empty string if the key doesn't exist yet (first run)
    let get = |key: &str| -> String {
        conn.query_row(
            "SELECT value FROM audit_info WHERE key = ?1",
            params![key],
            |row| row.get::<_, String>(0),
        )
        .unwrap_or_default()
    };

    Ok(AuditInfo {
        company_name:       get("company_name"),
        cnpj:               get("cnpj"),
        auditor_name:       get("auditor_name"),
        audit_date:         get("audit_date"),
        audit_scope:        get("audit_scope"),
        audit_objective:    get("audit_objective"),
        general_conclusion: get("general_conclusion"),
        responsible_contact: get("responsible_contact"),
        audit_location:     get("audit_location"),
    })
}

pub struct ImportResult {
    pub updated: usize,
    pub skipped: usize,
}

/// Reads the "Checklist" sheet from an .xlsx file and updates subclauses in the DB.
/// Columns (1-based, matching the spreadsheet header in row 6):
///   1  – Requisito (subclause text, e.g. "4.3 – ...")
///   7  – Constatações
///   8  – Evidência objetiva analisada
///   9  – Atende          → Conforme
///   10 – Atende parcialmente → Oportunidade de Melhoria
///   11 – Não atende      → Não Conforme
///   12 – Não se aplica   → keeps Pendente
///   13 – Plano de ação
pub fn import_excel_data(conn: &Connection, file_path: &str) -> std::result::Result<ImportResult, String> {
    let mut workbook: Xlsx<_> = open_workbook(file_path)
        .map_err(|e| format!("Erro ao abrir planilha: {}", e))?;

    let range = workbook
        .worksheet_range("Checklist")
        .map_err(|e| format!("Aba 'Checklist' não encontrada: {}", e))?;

    let mut updated = 0usize;
    let mut skipped = 0usize;

    // Rows 1-6 are the header area; data starts at row 7 (skip index 0-5).
    for row in range.rows().skip(6) {
        if row.is_empty() {
            skipped += 1;
            continue;
        }

        let col1 = excel_cell_str(&row[0]);
        let subclause_num = match parse_subclause_number(&col1) {
            Some(n) => n,
            None => {
                skipped += 1;
                continue;
            }
        };

        let status = excel_determine_status(row);

        let mut parts: Vec<String> = Vec::new();
        if let Some(s) = excel_cell_str_opt(row, 6) {
            parts.push(format!("Constatações:\n{}", s));
        }
        if let Some(s) = excel_cell_str_opt(row, 7) {
            parts.push(format!("Evidência analisada:\n{}", s));
        }
        if let Some(s) = excel_cell_str_opt(row, 12) {
            parts.push(format!("Plano de ação:\n{}", s));
        }
        let notes = parts.join("\n\n");

        let rows_affected = conn
            .execute(
                "UPDATE subclauses SET status = ?1, notes = ?2 WHERE subclause_number = ?3",
                params![status, notes, subclause_num],
            )
            .map_err(|e| e.to_string())?;

        if rows_affected > 0 {
            updated += 1;
        } else {
            skipped += 1;
        }
    }

    Ok(ImportResult { updated, skipped })
}

fn excel_cell_str(cell: &Data) -> String {
    match cell {
        Data::String(s) => s.trim().to_string(),
        Data::Float(f) => f.to_string(),
        Data::Int(i) => i.to_string(),
        Data::Bool(b) => b.to_string(),
        _ => String::new(),
    }
}

fn excel_cell_str_opt(row: &[Data], idx: usize) -> Option<String> {
    if idx >= row.len() {
        return None;
    }
    let s = excel_cell_str(&row[idx]);
    if s.is_empty() { None } else { Some(s) }
}

/// Extracts "X.Y" from the beginning of a cell value (e.g. "4.3 – Título" → "4.3").
fn parse_subclause_number(text: &str) -> Option<String> {
    let text = text.trim();
    let dot = text.find('.')?;
    if dot == 0 {
        return None;
    }
    let before = &text[..dot];
    if !before.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let after = &text[dot + 1..];
    let num_end = after
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(after.len());
    if num_end == 0 {
        return None;
    }
    Some(format!("{}.{}", before, &after[..num_end]))
}

fn excel_determine_status(row: &[Data]) -> &'static str {
    let is_x = |idx: usize| -> bool {
        if idx >= row.len() {
            return false;
        }
        matches!(&row[idx], Data::String(s) if s.trim().eq_ignore_ascii_case("x"))
    };
    if is_x(8) {
        "Conforme"
    } else if is_x(9) {
        "Oportunidade de Melhoria"
    } else if is_x(10) {
        "Não Conforme"
    } else {
        "Pendente"
    }
}

/// Persists all audit metadata fields using INSERT OR REPLACE.
pub fn save_audit_info(conn: &Connection, info: &AuditInfo) -> Result<()> {
    let pairs = [
        ("company_name",      info.company_name.as_str()),
        ("cnpj",              info.cnpj.as_str()),
        ("auditor_name",      info.auditor_name.as_str()),
        ("audit_date",        info.audit_date.as_str()),
        ("audit_scope",       info.audit_scope.as_str()),
        ("audit_objective",   info.audit_objective.as_str()),
        ("general_conclusion",info.general_conclusion.as_str()),
        ("responsible_contact", info.responsible_contact.as_str()),
        ("audit_location",    info.audit_location.as_str()),
    ];
    for (key, value) in pairs {
        conn.execute(
            "INSERT OR REPLACE INTO audit_info (key, value) VALUES (?1, ?2)",
            params![key, value],
        )?;
    }
    Ok(())
}
