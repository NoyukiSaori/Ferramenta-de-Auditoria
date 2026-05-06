# ISO 22301 Auditor

Uma aplicação desktop moderna e robusta para facilitar auditorias do Sistema de Gestão de Continuidade de Negócios (SGCN) com base na norma **ISO 22301:2019**. O aplicativo permite gerenciar as cláusulas da norma, documentar evidências e, com o auxílio de **Inteligência Artificial (IA) local**, analisar documentos para avaliar a conformidade automaticamente.

<div align="center">
  <img src="public/logo.png" alt="ISO 22301 Auditor Logo" width="250" />
</div>

## 🚀 Principais Recursos

- **Checklist Interativo da ISO 22301:** Navegue por todas as cláusulas (4 a 10) da norma, com descrições e critérios de avaliação embutidos.
- **Análise de Documentos com IA:** Selecione arquivos em **PDF** ou **DOCX** e deixe um modelo de linguagem local (LLM) avaliar automaticamente a conformidade com base nos critérios da norma.
- **Privacidade Total:** A análise com IA roda **100% localmente** na sua máquina utilizando modelos `.gguf` (via `llama-cpp-2`). Nenhum documento sensível da empresa auditada é enviado para a nuvem.
- **Gestão de Metadados da Auditoria:** Registre detalhes importantes como Nome da Empresa, CNPJ, Auditor Responsável, Escopo, Objetivo e Conclusão Geral.
- **Geração Automática de Relatórios:** Exporte um relatório final em **PDF** com design profissional, contendo um resumo executivo, dados da auditoria e o status detalhado de cada cláusula (Conforme, Não Conforme, Oportunidade de Melhoria, Pendente) com suas respectivas anotações.

## 🛠️ Tecnologias Utilizadas

- **Frontend:** React, TypeScript, Vite e Tailwind CSS. Interface moderna, rápida e com visual cyberpunk/sério.
- **Backend:** Rust, framework Tauri. Garantindo altíssima performance, segurança e integração nativa com o sistema operacional.
- **Banco de Dados:** SQLite (embutido) para persistência local dos dados da auditoria e configurações.
- **Inteligência Artificial:** `llama-cpp-2` no Rust para inferência local de modelos LLM.
- **Manipulação de Documentos:** `pdf-extract` e bibliotecas `zip` + `quick-xml` para leitura rápida de evidências documentais.

## 📦 Como Executar

### Pré-requisitos
- [Node.js](https://nodejs.org/)
- [Rust](https://rustup.rs/) (e dependências de build para Windows/Linux/macOS conforme documentação do Tauri)

### Passo a Passo

1. **Instale as dependências do frontend:**
   ```bash
   npm install
   ```

2. **Baixe um modelo de IA:**
   - Baixe um modelo `.gguf` (ex: Llama-3, Mistral) no formato quantizado de sua preferência.
   - Coloque-o em uma pasta acessível (você configurará o caminho pelo menu de Configurações dentro da aplicação).

3. **Inicie o servidor de desenvolvimento:**
   ```bash
   npm run tauri dev
   ```
   *Nota: na primeira execução, o Rust baixará e compilará todas as dependências do backend, o que pode demorar alguns minutos.*

## 📋 Como Usar

1. **Configuração da IA:** Acesse a aba **Configurações (Settings)** e selecione o arquivo do modelo `.gguf` que você baixou.
2. **Dados da Auditoria:** Na aba **Auditoria**, vá em **Dados da Auditoria** e preencha as informações básicas do cliente/escopo.
3. **Análise de Cláusulas:** Vá em **Cláusulas**, selecione a cláusula desejada, preencha o status e anotações.
4. **Análise Automatizada:** Se quiser, clique em **SELECIONAR DOCUMENTO** para anexar uma política/procedimento e depois em **ANALISAR EVIDÊNCIA COM IA**. A IA lerá o documento e julgará se ele atende aos critérios da cláusula selecionada.
5. **Relatório:** Ao finalizar a auditoria, clique em **GERAR RELATÓRIO**, escolha o local de salvamento e obtenha seu PDF finalizado.
