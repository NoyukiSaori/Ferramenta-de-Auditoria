use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};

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

    Ok(conn)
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
