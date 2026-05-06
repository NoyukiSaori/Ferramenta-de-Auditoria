use printpdf::*;
use printpdf::path::{PaintMode, WindingOrder};
use std::fs::File;
use std::io::BufWriter;
use crate::database::{AuditInfo, Clause};

// ── Palette ──────────────────────────────────────────────────────────────────
const DARK:   (f32, f32, f32) = (0.075, 0.094, 0.118); // #13182e
const GOLD:   (f32, f32, f32) = (0.878, 0.749, 0.298); // #e0be4c
const WHITE:  (f32, f32, f32) = (1.0,   1.0,   1.0  );
const LGRAY:  (f32, f32, f32) = (0.965, 0.965, 0.973); // light bg
const DTXT:   (f32, f32, f32) = (0.133, 0.149, 0.184); // dark text
const MTXT:   (f32, f32, f32) = (0.427, 0.443, 0.490); // medium text
const GREEN:  (f32, f32, f32) = (0.243, 0.682, 0.290);
const RED:    (f32, f32, f32) = (0.851, 0.231, 0.231);
const ORANGE: (f32, f32, f32) = (0.851, 0.537, 0.114);
const GRAY:   (f32, f32, f32) = (0.541, 0.553, 0.600);

// ── Page geometry ─────────────────────────────────────────────────────────────
const PW: f32 = 210.0; // A4 width mm
const PH: f32 = 297.0; // A4 height mm
const ML: f32 = 18.0;  // left margin
const MR: f32 = 18.0;  // right margin
const CW: f32 = PW - ML - MR; // content width

// ── Low-level helpers ─────────────────────────────────────────────────────────
fn c(rgb: (f32, f32, f32)) -> Color {
    Color::Rgb(Rgb::new(rgb.0, rgb.1, rgb.2, None))
}

fn rect(layer: &PdfLayerReference, x: f32, y: f32, w: f32, h: f32, fill: (f32, f32, f32)) {
    layer.set_fill_color(c(fill));
    layer.set_outline_color(c(fill));
    layer.add_polygon(Polygon {
        rings: vec![vec![
            (Point::new(Mm(x),     Mm(y)),     false),
            (Point::new(Mm(x + w), Mm(y)),     false),
            (Point::new(Mm(x + w), Mm(y + h)), false),
            (Point::new(Mm(x),     Mm(y + h)), false),
        ]],
        mode: PaintMode::Fill,
        winding_order: WindingOrder::NonZero,
    });
}

fn txt(layer: &PdfLayerReference, s: &str, sz: f32, x: f32, y: f32, color: (f32, f32, f32), font: &IndirectFontRef) {
    layer.set_fill_color(c(color));
    layer.use_text(s, sz, Mm(x), Mm(y), font);
}

fn status_color(s: &str) -> (f32, f32, f32) {
    match s {
        "Conforme"                  => GREEN,
        "Não Conforme"              => RED,
        "Oportunidade de Melhoria"  => ORANGE,
        _                           => GRAY,
    }
}

fn status_label(s: &str) -> &str {
    match s {
        "Conforme"                  => "CONFORME",
        "Não Conforme"              => "NAO CONFORME",
        "Oportunidade de Melhoria"  => "OPO. MELHORIA",
        _                           => "PENDENTE",
    }
}

/// Word-wrap plain text to fit ~`max_ch` characters per line.
fn wrap(text: &str, max_ch: usize) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for para in text.split('\n') {
        let words: Vec<&str> = para.split_whitespace().collect();
        if words.is_empty() { lines.push(String::new()); continue; }
        let mut cur = String::new();
        for w in words {
            if cur.is_empty() { cur = w.to_string(); }
            else if cur.len() + 1 + w.len() <= max_ch { cur.push(' '); cur.push_str(w); }
            else { lines.push(cur); cur = w.to_string(); }
        }
        if !cur.is_empty() { lines.push(cur); }
    }
    lines
}

fn page_footer(layer: &PdfLayerReference, page_num: usize, font: &IndirectFontRef) {
    rect(layer, 0.0, 0.0, PW, 9.0, DARK);
    txt(layer, "ISO 22301 AUDITOR  —  Relatorio de Auditoria Gerado Automaticamente", 6.5, ML, 3.0, MTXT, font);
    txt(layer, &page_num.to_string(), 6.5, PW - MR - 3.0, 3.0, MTXT, font);
}

fn page_header(layer: &PdfLayerReference, title: &str, bold: &IndirectFontRef, regular: &IndirectFontRef) {
    rect(layer, 0.0, PH - 18.0, PW, 18.0, DARK);
    txt(layer, "ISO 22301 AUDITOR", 7.0, ML, PH - 10.0, GOLD, bold);
    txt(layer, title, 9.0, ML, PH - 16.0, WHITE, bold);
    // separator
    rect(layer, 0.0, PH - 21.0, PW, 3.0, GOLD);
    let _ = regular;
}

// ── Public entry point ────────────────────────────────────────────────────────
pub fn generate(info: &AuditInfo, clauses: &[Clause], output_path: &str) -> Result<(), String> {
    let (doc, p1, l1) = PdfDocument::new("Relatorio ISO 22301", Mm(PW), Mm(PH), "Capa");
    let regular = doc.add_builtin_font(BuiltinFont::Helvetica)     .map_err(|e| e.to_string())?;
    let bold    = doc.add_builtin_font(BuiltinFont::HelveticaBold).map_err(|e| e.to_string())?;

    // ── 1. COVER PAGE ────────────────────────────────────────────────────────
    {
        let lay = doc.get_page(p1).get_layer(l1);

        // Dark header (top 95mm)
        rect(&lay, 0.0, PH - 95.0, PW, 95.0, DARK);
        // Gold accent stripe
        rect(&lay, 0.0, PH - 98.0, PW, 3.0, GOLD);
        // Vertical gold bar
        rect(&lay, ML, PH - 88.0, 1.5, 30.0, GOLD);

        txt(&lay, "RELATORIO DE AUDITORIA",                     22.0, ML + 7.0, PH - 45.0, WHITE,  &bold);
        txt(&lay, "ISO 22301:2019",                             13.0, ML + 7.0, PH - 56.0, GOLD,   &bold);
        txt(&lay, "Gestao de Continuidade de Negocios (SGCN)",   9.0, ML + 7.0, PH - 65.0, MTXT,   &regular);
        txt(&lay, "Sistema de Gestao de Continuidade de Negocios", 8.0, ML + 7.0, PH - 73.0, MTXT, &regular);

        // Company block
        let cy = PH - 110.0;
        rect(&lay, ML, cy - 1.0, CW, 0.4, LGRAY);
        txt(&lay, "ORGANIZACAO AUDITADA", 7.5, ML, cy + 4.0, MTXT, &bold);
        let co = if info.company_name.is_empty() { "—" } else { &info.company_name };
        txt(&lay, co, 16.0, ML, cy - 14.0, DTXT, &bold);
        if !info.cnpj.is_empty() {
            txt(&lay, &format!("CNPJ: {}", info.cnpj), 9.0, ML, cy - 22.0, MTXT, &regular);
        }

        // Info grid (2 columns)
        let gy = PH - 155.0;
        let col2 = ML + CW / 2.0 + 5.0;
        for (lbl, val, dy) in [
            ("AUDITOR RESPONSAVEL", if info.auditor_name.is_empty() { "—" } else { &info.auditor_name }, 0.0_f32),
            ("DATA DA AUDITORIA",   if info.audit_date.is_empty()   { "—" } else { &info.audit_date   }, -20.0),
            ("LOCAL",              if info.audit_location.is_empty(){ "—" } else { &info.audit_location}, -40.0),
        ] {
            txt(&lay, lbl, 7.0, ML,  gy + dy + 6.0, MTXT, &bold);
            txt(&lay, val, 10.0, ML, gy + dy,        DTXT, &regular);
        }
        for (lbl, val, dy) in [
            ("NORMA DE REFERENCIA", "ISO 22301:2019", 0.0_f32),
            ("CONTATO", if info.responsible_contact.is_empty() { "—" } else { &info.responsible_contact }, -20.0),
        ] {
            txt(&lay, lbl, 7.0, col2, gy + dy + 6.0, MTXT, &bold);
            txt(&lay, val, 10.0, col2, gy + dy,       DTXT, &regular);
        }

        // Summary stat boxes
        let conformes   = clauses.iter().filter(|c| c.status == "Conforme").count();
        let nao_conf    = clauses.iter().filter(|c| c.status == "Não Conforme").count();
        let oportunidade= clauses.iter().filter(|c| c.status == "Oportunidade de Melhoria").count();
        let pendentes   = clauses.iter().filter(|c| c.status == "Pendente").count();

        let bw = CW / 4.0 - 3.0;
        let by = PH - 230.0;
        for (i, (n, lbl, col)) in [
            (conformes,    "CONFORMES",     GREEN),
            (nao_conf,     "NAO CONFORMES", RED),
            (oportunidade, "OPO. MELHORIA", ORANGE),
            (pendentes,    "PENDENTES",     GRAY),
        ].iter().enumerate() {
            let bx = ML + i as f32 * (bw + 4.0);
            rect(&lay, bx,       by,       bw, 24.0, LGRAY);
            rect(&lay, bx,       by + 22.0, bw, 2.0, *col);
            txt(&lay, &n.to_string(), 20.0, bx + 4.0, by + 8.0, *col,  &bold);
            txt(&lay, lbl, 6.5, bx + 4.0, by + 3.5, MTXT, &bold);
        }

        // Scope
        if !info.audit_scope.is_empty() {
            let sy = PH - 262.0;
            txt(&lay, "ESCOPO DA AUDITORIA", 7.5, ML, sy + 6.0, MTXT, &bold);
            rect(&lay, ML, sy + 4.5, CW, 0.3, LGRAY);
            let mut yy = sy;
            for line in wrap(&info.audit_scope, 100).iter().take(4) {
                txt(&lay, line, 8.5, ML, yy, DTXT, &regular);
                yy -= 5.5;
            }
        }

        page_footer(&lay, 1, &regular);
    }

    // ── 2. AUDIT INFO / OBJECTIVE PAGE ────────────────────────────────────────
    {
        let (p, li) = doc.add_page(Mm(PW), Mm(PH), "Info");
        let lay = doc.get_page(p).get_layer(li);
        page_header(&lay, "DADOS DA AUDITORIA", &bold, &regular);

        let mut y = PH - 35.0;
        let line_h = 14.0_f32;

        for (lbl, val) in [
            ("Empresa / Organizacao", info.company_name.as_str()),
            ("CNPJ", info.cnpj.as_str()),
            ("Auditor Responsavel", info.auditor_name.as_str()),
            ("Contato do Responsavel", info.responsible_contact.as_str()),
            ("Data da Auditoria", info.audit_date.as_str()),
            ("Local da Auditoria", info.audit_location.as_str()),
            ("Norma de Referencia", "ISO 22301:2019"),
        ] {
            rect(&lay, ML, y - line_h + 2.0, CW, line_h, LGRAY);
            txt(&lay, lbl, 7.0, ML + 2.0, y - 2.5, MTXT, &bold);
            let v = if val.is_empty() { "—" } else { val };
            txt(&lay, v, 10.0, ML + 2.0, y - 9.0, DTXT, &regular);
            y -= line_h + 2.0;
        }

        y -= 6.0;
        for (lbl, val) in [
            ("ESCOPO DA AUDITORIA", info.audit_scope.as_str()),
            ("OBJETIVO DA AUDITORIA", info.audit_objective.as_str()),
            ("CONCLUSAO GERAL", info.general_conclusion.as_str()),
        ] {
            txt(&lay, lbl, 8.0, ML, y, MTXT, &bold);
            rect(&lay, ML, y - 2.0, CW, 0.4, GOLD);
            y -= 7.0;
            let v = if val.is_empty() { "—" } else { val };
            for line in wrap(v, 95).iter().take(5) {
                if y < 18.0 { break; }
                txt(&lay, line, 9.0, ML, y, DTXT, &regular);
                y -= 5.5;
            }
            y -= 8.0;
        }

        page_footer(&lay, 2, &regular);
    }

    // ── 3. CLAUSE PAGES ───────────────────────────────────────────────────────
    for (idx, clause) in clauses.iter().enumerate() {
        let (p, li) = doc.add_page(Mm(PW), Mm(PH), &format!("Clausula {}", clause.clause_number));
        let lay = doc.get_page(p).get_layer(li);

        let title = format!("CLAUSULA {} — {}", clause.clause_number, clause.title.to_uppercase());
        page_header(&lay, &title, &bold, &regular);

        let col = status_color(&clause.status);
        let lbl = status_label(&clause.status);

        // Status badge
        let bw = 48.0_f32;
        rect(&lay, PW - MR - bw, PH - 17.5, bw, 10.0, col);
        txt(&lay, lbl, 7.5, PW - MR - bw + 3.0, PH - 13.5, WHITE, &bold);

        let mut y = PH - 32.0;

        // Description
        if let Some(desc) = &clause.description {
            txt(&lay, "DESCRICAO DA CLAUSULA", 7.5, ML, y, MTXT, &bold);
            y -= 5.0;
            rect(&lay, ML, y - 1.0, CW, 0.3, LGRAY);
            y -= 4.0;
            for line in wrap(desc, 98) {
                if y < 18.0 { break; }
                txt(&lay, &line, 9.0, ML, y, DTXT, &regular);
                y -= 5.5;
            }
            y -= 6.0;
        }

        // Status line
        rect(&lay, ML, y - 2.0, CW, 12.0, LGRAY);
        rect(&lay, ML, y - 2.0, 3.0, 12.0, col);
        txt(&lay, "STATUS:", 7.5, ML + 6.0, y + 4.5, MTXT, &bold);
        txt(&lay, &clause.status, 9.5, ML + 28.0, y + 4.5, col, &bold);
        y -= 18.0;

        // Auditor notes
        txt(&lay, "ANOTACOES DO AUDITOR", 7.5, ML, y, MTXT, &bold);
        rect(&lay, ML, y - 2.0, CW, 0.3, GOLD);
        y -= 7.0;
        let notes = clause.notes.trim();
        let note_lines = if notes.is_empty() {
            vec!["(nenhuma anotacao registrada)".to_string()]
        } else {
            wrap(notes, 95)
        };
        let note_h = (note_lines.len() as f32 * 5.5 + 8.0_f32).min(60.0);
        rect(&lay, ML, y - note_h + 4.0, CW, note_h, LGRAY);
        let mut ny = y;
        for line in note_lines.iter().take(10) {
            if ny < 18.0 { break; }
            let color = if notes.is_empty() { MTXT } else { DTXT };
            txt(&lay, line, 9.0, ML + 3.0, ny, color, &regular);
            ny -= 5.5;
        }
        y -= note_h + 8.0;

        // Evidence
        if let Some(ev) = &clause.evidence_path {
            txt(&lay, "EVIDENCIA DOCUMENTAL", 7.5, ML, y, MTXT, &bold);
            rect(&lay, ML, y - 2.0, CW, 0.3, GOLD);
            y -= 7.0;
            let fname = std::path::Path::new(ev).file_name()
                .and_then(|n| n.to_str()).unwrap_or(ev.as_str());
            txt(&lay, fname, 9.0, ML + 3.0, y, DTXT, &regular);
        }

        // Page number
        page_footer(&lay, idx + 3, &regular);
    }

    // ── Save ──────────────────────────────────────────────────────────────────
    let file = File::create(output_path).map_err(|e| e.to_string())?;
    doc.save(&mut BufWriter::new(file)).map_err(|e| e.to_string())?;
    Ok(())
}
