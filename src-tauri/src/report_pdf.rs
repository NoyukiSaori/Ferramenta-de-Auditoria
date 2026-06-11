use printpdf::*;
use printpdf::path::{PaintMode, WindingOrder};
use std::fs::File;
use std::io::BufWriter;
use crate::database::{AuditInfo, Clause, Subclause};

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

/// Draws one filled annular sector (donut slice) from angle `a0` to `a1` (radians).
/// The ring is built by walking the outer arc forward then the inner arc backward.
fn donut_seg(
    layer: &PdfLayerReference,
    cx: f32, cy: f32, r_out: f32, r_in: f32,
    a0: f32, a1: f32, fill: (f32, f32, f32),
) {
    let span = (a1 - a0).abs();
    let steps = ((span / 0.0873).ceil() as usize).max(2); // ~5 deg per step
    let mut ring: Vec<(Point, bool)> = Vec::with_capacity(steps * 2 + 2);
    for i in 0..=steps {
        let t = a0 + (a1 - a0) * (i as f32 / steps as f32);
        ring.push((Point::new(Mm(cx + r_out * t.cos()), Mm(cy + r_out * t.sin())), false));
    }
    for i in 0..=steps {
        let t = a1 + (a0 - a1) * (i as f32 / steps as f32);
        ring.push((Point::new(Mm(cx + r_in * t.cos()), Mm(cy + r_in * t.sin())), false));
    }
    layer.set_fill_color(c(fill));
    layer.set_outline_color(c(fill));
    layer.add_polygon(Polygon {
        rings: vec![ring],
        mode: PaintMode::Fill,
        winding_order: WindingOrder::NonZero,
    });
}

/// Draws a complete donut chart, one colored slice per (count, color) entry.
/// Slices run clockwise starting at the top. An all-zero dataset yields a gray ring.
fn donut_chart(
    layer: &PdfLayerReference,
    cx: f32, cy: f32, r_out: f32, r_in: f32,
    data: &[(usize, (f32, f32, f32))],
) {
    use std::f32::consts::{FRAC_PI_2, TAU};
    let total: usize = data.iter().map(|(n, _)| *n).sum();
    if total == 0 {
        donut_seg(layer, cx, cy, r_out, r_in, 0.0, TAU, LGRAY);
        return;
    }
    let mut a = FRAC_PI_2; // start at top
    for (n, col) in data {
        if *n == 0 { continue; }
        let frac = *n as f32 / total as f32;
        let a1 = a - frac * TAU; // clockwise
        donut_seg(layer, cx, cy, r_out, r_in, a, a1, *col);
        a = a1;
    }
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

/// Creates a fresh A4 content page with header + footer already drawn and
/// returns its layer reference. Used for the flowing subclause section.
fn add_content_page(
    doc: &PdfDocumentReference,
    title: &str,
    page_no: usize,
    bold: &IndirectFontRef,
    regular: &IndirectFontRef,
) -> PdfLayerReference {
    let (p, li) = doc.add_page(Mm(PW), Mm(PH), title);
    let lay = doc.get_page(p).get_layer(li);
    page_header(&lay, title, bold, regular);
    page_footer(&lay, page_no, regular);
    lay
}

// ── Public entry point ────────────────────────────────────────────────────────
pub fn generate(info: &AuditInfo, clauses: &[Clause], subclauses: &[Subclause], output_path: &str) -> Result<(), String> {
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

        // Conformity donut chart + legend (computed per subclause)
        let conformes   = subclauses.iter().filter(|s| s.status == "Conforme").count();
        let nao_conf    = subclauses.iter().filter(|s| s.status == "Não Conforme").count();
        let oportunidade= subclauses.iter().filter(|s| s.status == "Oportunidade de Melhoria").count();
        let pendentes   = subclauses.iter().filter(|s| s.status == "Pendente").count();
        let total = conformes + nao_conf + oportunidade + pendentes;

        // Section title
        txt(&lay, "RESUMO DE CONFORMIDADE", 8.5, ML, 92.0, MTXT, &bold);
        rect(&lay, ML, 89.5, CW, 0.4, GOLD);

        // Donut chart (slices in legend order: conforme, oportunidade, nao conforme, pendente)
        let cx = ML + 30.0;
        let cy = 50.0;
        donut_chart(&lay, cx, cy, 30.0, 17.0, &[
            (conformes,    GREEN),
            (oportunidade, ORANGE),
            (nao_conf,     RED),
            (pendentes,    GRAY),
        ]);
        // Total in the hole
        let total_str = total.to_string();
        txt(&lay, &total_str, 17.0, cx - total_str.len() as f32 * 2.6, cy - 1.0, DTXT, &bold);
        txt(&lay, "ITENS", 6.5, cx - 6.5, cy - 8.0, MTXT, &bold);

        // Legend with counts and percentages
        let lx = ML + 72.0;
        let mut ly = 72.0_f32;
        for (n, lbl, col) in [
            (conformes,    "CONFORMES",                GREEN),
            (oportunidade, "OPORTUNIDADE DE MELHORIA", ORANGE),
            (nao_conf,     "NAO CONFORMES",            RED),
            (pendentes,    "PENDENTES",                GRAY),
        ] {
            rect(&lay, lx, ly - 0.5, 7.0, 7.0, col);
            txt(&lay, &n.to_string(), 13.0, lx + 11.0, ly, DTXT, &bold);
            let pct = if total > 0 { (n as f32 / total as f32 * 100.0).round() as i32 } else { 0 };
            txt(&lay, &format!("{}  ({}%)", lbl, pct), 7.0, lx + 11.0, ly - 4.5, MTXT, &bold);
            ly -= 15.0;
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

    // ── 3. CLAUSE + SUBCLAUSE PAGES ───────────────────────────────────────────
    // Subclauses flow continuously; new pages are added as the vertical cursor
    // runs out of room, so a clause may span more than one page.
    {
        const BOTTOM: f32 = 16.0; // keep clear of the footer
        let mut page_no = 3;
        let mut lay = add_content_page(&doc, "RESULTADOS POR CLAUSULA", page_no, &bold, &regular);
        let mut y = PH - 30.0;

        for clause in clauses.iter() {
            let subs: Vec<&Subclause> = subclauses
                .iter()
                .filter(|s| s.clause_number == clause.clause_number)
                .collect();

            // Clause heading bar — keep it with at least its first subclause.
            if y < 60.0 {
                page_no += 1;
                lay = add_content_page(&doc, "RESULTADOS POR CLAUSULA (cont.)", page_no, &bold, &regular);
                y = PH - 30.0;
            }
            rect(&lay, ML, y - 3.0, CW, 10.0, DARK);
            rect(&lay, ML, y - 3.0, 2.0, 10.0, GOLD);
            txt(
                &lay,
                &format!("CLAUSULA {} — {}", clause.clause_number, clause.title.to_uppercase()),
                9.5, ML + 5.0, y + 0.5, WHITE, &bold,
            );
            y -= 16.0;

            for s in subs {
                let col = status_color(&s.status);
                let lbl = status_label(&s.status);
                let crit_lines = wrap(&s.criterion, 92);
                let notes = s.notes.trim();
                let note_lines: Vec<String> = if notes.is_empty() {
                    vec!["(nenhuma anotacao registrada)".to_string()]
                } else {
                    wrap(notes, 92)
                };
                let ev_name = s.evidence_path.as_ref().map(|ev| {
                    std::path::Path::new(ev)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or(ev.as_str())
                        .to_string()
                });

                // Estimate block height to decide on a page break.
                let block_h = 8.0
                    + crit_lines.len() as f32 * 4.5
                    + 6.0
                    + note_lines.len().min(8) as f32 * 4.5
                    + if ev_name.is_some() { 7.0 } else { 0.0 }
                    + 8.0;
                if y - block_h < BOTTOM {
                    page_no += 1;
                    lay = add_content_page(&doc, "RESULTADOS POR CLAUSULA (cont.)", page_no, &bold, &regular);
                    y = PH - 30.0;
                }

                // Subclause number + status badge
                txt(&lay, &format!("SUBCLAUSULA {}", s.subclause_number), 9.0, ML, y, DTXT, &bold);
                let bw = 42.0_f32;
                rect(&lay, PW - MR - bw, y - 2.5, bw, 7.0, col);
                txt(&lay, lbl, 6.5, PW - MR - bw + 2.5, y - 0.5, WHITE, &bold);
                y -= 7.0;

                // Criterion
                for line in crit_lines.iter() {
                    if y < BOTTOM { break; }
                    txt(&lay, line, 8.0, ML + 3.0, y, MTXT, &regular);
                    y -= 4.5;
                }
                y -= 3.0;

                // Notes
                txt(&lay, "ANOTACOES:", 6.5, ML + 3.0, y, MTXT, &bold);
                y -= 4.5;
                for line in note_lines.iter().take(8) {
                    if y < BOTTOM { break; }
                    let color = if notes.is_empty() { GRAY } else { DTXT };
                    txt(&lay, line, 8.5, ML + 3.0, y, color, &regular);
                    y -= 4.5;
                }

                // Evidence
                if let Some(fname) = &ev_name {
                    y -= 1.0;
                    txt(&lay, &format!("EVIDENCIA: {}", fname), 7.5, ML + 3.0, y, DTXT, &bold);
                    y -= 4.5;
                }

                // Separator
                y -= 3.0;
                rect(&lay, ML, y, CW, 0.3, LGRAY);
                y -= 6.0;
            }

            y -= 4.0;
        }
    }

    // ── Save ──────────────────────────────────────────────────────────────────
    let file = File::create(output_path).map_err(|e| e.to_string())?;
    doc.save(&mut BufWriter::new(file)).map_err(|e| e.to_string())?;
    Ok(())
}
