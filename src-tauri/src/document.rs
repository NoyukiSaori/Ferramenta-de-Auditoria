use std::io::Read;
use std::path::Path;

/// Extracts plain text from a file, dispatching by extension.
/// Supports: .pdf, .docx
pub fn extract_text(file_path: &str) -> Result<String, String> {
    let path = Path::new(file_path);
    if !path.exists() {
        return Err(format!("Arquivo não encontrado: {}", file_path));
    }

    match path.extension().and_then(|e| e.to_str()).map(|e| e.to_lowercase()).as_deref() {
        Some("pdf")  => extract_pdf(path),
        Some("docx") => extract_docx(path),
        Some(ext)    => Err(format!("Formato '{}' não suportado. Use PDF ou DOCX.", ext)),
        None         => Err("Arquivo sem extensão reconhecida.".to_string()),
    }
}

fn extract_pdf(path: &Path) -> Result<String, String> {
    pdf_extract::extract_text(path)
        .map_err(|e| format!("Falha ao extrair texto do PDF: {}", e))
}

fn extract_docx(path: &Path) -> Result<String, String> {
    // .docx is a ZIP archive; the body text lives in word/document.xml
    let file = std::fs::File::open(path)
        .map_err(|e| format!("Não foi possível abrir o arquivo DOCX: {}", e))?;

    let mut archive = zip::ZipArchive::new(file)
        .map_err(|e| format!("Arquivo DOCX inválido (não é um ZIP): {}", e))?;

    let mut xml_content = String::new();
    {
        let mut doc_xml = archive
            .by_name("word/document.xml")
            .map_err(|_| "word/document.xml não encontrado dentro do DOCX.".to_string())?;
        doc_xml
            .read_to_string(&mut xml_content)
            .map_err(|e| format!("Falha ao ler word/document.xml: {}", e))?;
    }

    // Parse the XML and collect text from <w:t> elements
    extract_text_from_xml(&xml_content)
}

fn extract_text_from_xml(xml: &str) -> Result<String, String> {
    use quick_xml::Reader;
    use quick_xml::events::Event;

    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);

    let mut output = String::new();
    let mut in_text_elem = false;
    let mut buf = Vec::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) | Ok(Event::Empty(ref e)) => {
                match e.local_name().as_ref() {
                    b"t"        => in_text_elem = true,
                    b"p"        => { if !output.is_empty() { output.push('\n'); } }
                    b"br" | b"cr" => output.push('\n'),
                    _ => {}
                }
            }
            Ok(Event::End(ref e)) => {
                if e.local_name().as_ref() == b"t" {
                    in_text_elem = false;
                }
            }
            Ok(Event::Text(ref e)) => {
                if in_text_elem {
                    // Use raw UTF-8 bytes — avoids unescape() API differences across versions
                    if let Ok(s) = std::str::from_utf8(e.as_ref()) {
                        output.push_str(s);
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => return Err(format!("Erro ao parsear XML do DOCX: {}", e)),
            _ => {}
        }
        buf.clear();
    }

    Ok(output)
}
