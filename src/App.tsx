import { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import {
  ShieldCheck, BrainCircuit, FileSearch, FileText,
  CheckCircle, AlertTriangle, AlertCircle, Settings, RefreshCw,
  FolderOpen, ChevronRight, Cpu, FileOutput, Building2, Save
} from 'lucide-react';

interface Clause {
  id: number;
  clause_number: string;
  title: string;
  description: string | null;
  status: string;
  notes: string;
  evidence_path: string | null;
}

interface AuditInfo {
  company_name: string;
  cnpj: string;
  auditor_name: string;
  audit_date: string;
  audit_scope: string;
  audit_objective: string;
  general_conclusion: string;
  responsible_contact: string;
  audit_location: string;
}

type Tab = 'audit' | 'settings';
type AuditView = 'clause' | 'info' | 'report';

const emptyAuditInfo: AuditInfo = {
  company_name: '', cnpj: '', auditor_name: '', audit_date: '',
  audit_scope: '', audit_objective: '', general_conclusion: '',
  responsible_contact: '', audit_location: '',
};

// ── ISO 22301:2019 evaluation criteria per clause ───────────────────────────
const CLAUSE_CRITERIA: Record<string, { subclause: string; criterion: string }[]> = {
  '4': [
    { subclause: '4.1', criterion: 'A organização identificou e documentou os fatores internos e externos relevantes que afetam sua capacidade de atingir os objetivos do SGCN (partes interessadas, regulamentações, ambiente político, econômico e tecnológico).' },
    { subclause: '4.2', criterion: 'As necessidades e expectativas das partes interessadas pertinentes foram determinadas e revisadas periodicamente, incluindo requisitos legais, regulamentares e contratuais.' },
    { subclause: '4.3', criterion: 'O escopo do SGCN está claramente definido e documentado, incluindo as fronteiras, locais, ativos, tecnologias e atividades abrangidas, com justificativa para exclusões.' },
    { subclause: '4.4', criterion: 'A organização estabeleceu, implementou, mantém e melhora continuamente o SGCN conforme os requisitos da ISO 22301:2019.' },
  ],
  '5': [
    { subclause: '5.1', criterion: 'A alta direção demonstra liderança e comprometimento com o SGCN: definindo política, garantindo recursos, promovendo melhoria contínua e integrando o SGCN aos processos de negócio.' },
    { subclause: '5.2', criterion: 'A política de continuidade de negócios está documentada, é adequada ao propósito da organização, inclui objetivos, e é comunicada, disponível e revisada periodicamente.' },
    { subclause: '5.3', criterion: 'Papéis, responsabilidades e autoridades relevantes para o SGCN foram atribuídos, comunicados e compreendidos em toda a organização.' },
  ],
  '6': [
    { subclause: '6.1', criterion: 'A organização determinou riscos e oportunidades que precisam ser abordados para garantir que o SGCN alcance seus resultados, com ações planejadas e integradas ao SGCN.' },
    { subclause: '6.2', criterion: 'Os objetivos de continuidade de negócios estão estabelecidos, são mensuráveis, consistentes com a política, monitorados, comunicados e atualizados conforme necessário.' },
  ],
  '7': [
    { subclause: '7.1', criterion: 'A organização determinou e forneceu os recursos necessários (humanos, infraestrutura, tecnologia, financeiros) para o estabelecimento, implementação, manutenção e melhoria contínua do SGCN.' },
    { subclause: '7.2', criterion: 'A organização determinou a competência necessária, assegurou que as pessoas são competentes com base em educação, treinamento ou experiência, e mantém evidências documentadas.' },
    { subclause: '7.3', criterion: 'As pessoas que trabalham sob o controle da organização estão conscientes da política de BC, sua contribuição para a eficácia do SGCN e as implicações do não atendimento.' },
    { subclause: '7.4', criterion: 'A organização determinou as comunicações internas e externas relevantes para o SGCN: o quê, quando, com quem, como comunicar e quem é responsável.' },
    { subclause: '7.5', criterion: 'A informação documentada exigida pela norma e necessária para a eficácia do SGCN está disponível, protegida, controlada, retida e eliminada conforme procedimentos definidos.' },
  ],
  '8': [
    { subclause: '8.1', criterion: 'A organização planejou, implementou, controlou e revisou os processos necessários para cumprir os requisitos do SGCN, mantendo informação documentada para demonstrar conformidade.' },
    { subclause: '8.2', criterion: 'Foi realizada a Análise de Impacto nos Negócios (BIA) para identificar atividades críticas, RTO, RPO, dependências e impactos da interrupção. A avaliação de riscos identificou, analisou e tratou os riscos relevantes.' },
    { subclause: '8.3', criterion: 'Estratégias e soluções de continuidade foram selecionadas com base nos resultados da BIA e da avaliação de riscos, considerando custo-benefício, viabilidade e alinhamento com os requisitos da organização.' },
    { subclause: '8.4', criterion: 'Planos de continuidade de negócios documentados foram desenvolvidos e implementados, incluindo: procedimentos de ativação, papéis e responsabilidades, comunicação interna/externa, ações de resposta e recuperação.' },
    { subclause: '8.5', criterion: 'O programa de exercícios e testes do SGCN foi implementado, com objetivos definidos, frequência adequada, resultados documentados e lições aprendidas utilizadas para melhoria.' },
    { subclause: '8.6', criterion: 'A documentação do SGCN é avaliada periodicamente para garantir que permanece precisa, atualizada e reflete a capacidade real de continuidade da organização.' },
  ],
  '9': [
    { subclause: '9.1', criterion: 'A organização definiu o que monitorar e medir, os métodos de análise e avaliação, quando e quem realiza o monitoramento, e quando os resultados serão analisados e comunicados.' },
    { subclause: '9.2', criterion: 'Auditorias internas do SGCN são realizadas em intervalos planejados, por auditores imparciais, com programa documentado, resultados reportados à direção e ações corretivas tomadas.' },
    { subclause: '9.3', criterion: 'A alta direção realiza análise crítica do SGCN em intervalos planejados, considerando: status de ações anteriores, mudanças no contexto, desempenho, oportunidades de melhoria e recursos.' },
  ],
  '10': [
    { subclause: '10.1', criterion: 'Quando ocorre uma não conformidade, a organização reage, avalia a necessidade de ação corretiva para eliminar as causas, implementa ações e verifica sua eficácia. Informação documentada é mantida como evidência.' },
    { subclause: '10.2', criterion: 'A organização melhora continuamente a pertinência, adequação e eficácia do SGCN, utilizando os resultados de auditorias, análises críticas, exercícios, incidentes e lições aprendidas.' },
  ],
};

export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>('audit');
  const [auditView, setAuditView] = useState<AuditView>('clause');
  const [clauses, setClauses] = useState<Clause[]>([]);
  const [selectedClause, setSelectedClause] = useState<Clause | null>(null);
  const [aiResult, setAiResult] = useState<string>('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  // Audit info state
  const [auditInfo, setAuditInfo] = useState<AuditInfo>(emptyAuditInfo);
  const [infoSaveStatus, setInfoSaveStatus] = useState<'idle'|'saved'|'error'>('idle');

  // Report state
  const [isGenerating, setIsGenerating] = useState(false);
  const [reportStatus, setReportStatus] = useState<string>('');

  // Settings state
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [currentModelPath, setCurrentModelPath] = useState<string>('');
  const [modelSaveStatus, setModelSaveStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const [isLoadingModels, setIsLoadingModels] = useState(false);

  useEffect(() => {
    loadClauses();
    loadModelConfig();
    loadAuditInfo();
  }, []);

  const loadClauses = async () => {
    try {
      const result: Clause[] = await invoke('get_clauses');
      setClauses(result);
      if (result.length > 0 && !selectedClause) {
        setSelectedClause(result[0]);
      }
    } catch (error) {
      console.error('Failed to load clauses', error);
    }
  };

  const loadModelConfig = async () => {
    try {
      const path: string = await invoke('get_model_path');
      setCurrentModelPath(path);
    } catch (error) {
      console.error('Failed to load model path', error);
    }
  };

  const refreshModels = async () => {
    setIsLoadingModels(true);
    try {
      const models: string[] = await invoke('list_gguf_models');
      setAvailableModels(models);
    } catch (error) {
      console.error('Failed to list models', error);
    } finally {
      setIsLoadingModels(false);
    }
  };

  const loadAuditInfo = async () => {
    try {
      const info: AuditInfo = await invoke('get_audit_info');
      setAuditInfo(info);
    } catch (error) {
      console.error('Failed to load audit info', error);
    }
  };

  const handleSaveAuditInfo = async () => {
    try {
      await invoke('save_audit_info', { info: auditInfo });
      setInfoSaveStatus('saved');
      setTimeout(() => setInfoSaveStatus('idle'), 2000);
    } catch (error) {
      setInfoSaveStatus('error');
      setTimeout(() => setInfoSaveStatus('idle'), 3000);
    }
  };

  const handleGenerateReport = async () => {
    setIsGenerating(true);
    setReportStatus('');
    try {
      const outputPath = await save({
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
        defaultPath: 'relatorio_auditoria_iso22301.pdf',
      });
      if (!outputPath) { setIsGenerating(false); return; }
      await invoke('generate_report', { outputPath });
      setReportStatus(`Relatório salvo em:\n${outputPath}`);
    } catch (error) {
      setReportStatus(`Erro ao gerar relatório: ${error}`);
    } finally {
      setIsGenerating(false);
    }
  };


  const handleSelectModelFile = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: 'GGUF Model', extensions: ['gguf'] }]
      });
      if (selected && typeof selected === 'string') {
        setCurrentModelPath(selected);
      }
    } catch (error) {
      console.error('Error selecting model file', error);
    }
  };

  const handleSaveModel = async () => {
    try {
      await invoke('set_model_path', { path: currentModelPath });
      setModelSaveStatus('saved');
      setTimeout(() => setModelSaveStatus('idle'), 2000);
    } catch (error) {
      console.error('Failed to set model path', error);
      setModelSaveStatus('error');
      setTimeout(() => setModelSaveStatus('idle'), 3000);
    }
  };

  const handleSave = async (clause: Clause) => {
    try {
      await invoke('update_clause_status', {
        id: clause.id,
        status: clause.status,
        notes: clause.notes,
        evidencePath: clause.evidence_path
      });
      loadClauses();
    } catch (error) {
      console.error('Failed to update clause', error);
      alert("Erro ao salvar: " + error);
    }
  };

  const handleSelectEvidence = async () => {
    if (!selectedClause) return;
    try {
      const selected = await open({
        multiple: false,
        filters: [
          { name: 'Documentos', extensions: ['pdf', 'docx'] },
          { name: 'PDF', extensions: ['pdf'] },
          { name: 'Word (DOCX)', extensions: ['docx'] },
        ]
      });
      if (selected && typeof selected === 'string') {
        const updated = { ...selectedClause, evidence_path: selected };
        setSelectedClause(updated);
        handleSave(updated);
      }
    } catch (error) {
      console.error('Error selecting file', error);
    }
  };

  const handleAnalyzeAI = async () => {
    if (!selectedClause?.evidence_path) {
      alert("Por favor, anexe uma evidência primeiro.");
      return;
    }
    setIsAnalyzing(true);
    setAiResult("CARREGANDO MODELO E ANALISANDO DOCUMENTO...\nIsso pode demorar alguns minutos dependendo do seu hardware.");
    try {
      // Build criteria string from the ISO 22301 map
      const clauseCriteria = CLAUSE_CRITERIA[selectedClause.clause_number] ?? [];
      const criteriaText = clauseCriteria.length > 0
        ? clauseCriteria.map(c => `[${c.subclause}] ${c.criterion}`).join('\n')
        : 'Avaliar se o documento demonstra conformidade com os requisitos gerais da cláusula.';

      const result: string = await invoke('analyze_evidence', {
        evidencePath: selectedClause.evidence_path,
        clauseTitle: selectedClause.title,
        criteria: criteriaText,
      });
      setAiResult(result);
    } catch (error) {
      setAiResult(`ERRO NA ANÁLISE: ${error}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'Conforme': return <CheckCircle className="w-4 h-4 text-[#e4f27f]" />;
      case 'Não Conforme': return <AlertTriangle className="w-4 h-4 text-red-500" />;
      case 'Oportunidade de Melhoria': return <AlertCircle className="w-4 h-4 text-amber-500" />;
      default: return <ShieldCheck className="w-4 h-4 text-zinc-600" />;
    }
  };

  const modelFileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

  return (
    <div className="flex h-screen bg-[#0a0a0a] text-zinc-300 overflow-hidden font-sans uppercase tracking-wider">

      {/* ── LEFT SIDEBAR ── */}
      <div className="w-72 border-r border-[#2a2a2a] bg-[#0f0f0f] flex flex-col shrink-0">

        {/* Header */}
        <div className="p-5 border-b border-[#2a2a2a] bg-[#141414]">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-[#e4f27f]" style={{ filter: 'drop-shadow(0 0 4px rgba(228,242,127,0.6))' }} />
            <span className="text-sm font-bold tracking-widest text-zinc-100">ISO 22301 AUDITOR</span>
          </div>
          <p className="text-[10px] text-zinc-600 mt-1.5 font-mono">SYS.CONTINUIDADE.DE.NEGOCIOS</p>
        </div>

        {/* Nav Tabs */}
        <div className="flex border-b border-[#2a2a2a]">
          <button
            onClick={() => setActiveTab('audit')}
            className={`flex-1 flex items-center justify-center gap-2 py-3 text-[11px] font-bold tracking-widest transition-colors border-b-2 ${
              activeTab === 'audit'
                ? 'border-[#e4f27f] text-[#e4f27f] bg-[#e4f27f]/5'
                : 'border-transparent text-zinc-500 hover:text-zinc-300 hover:bg-[#1a1a1a]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            AUDITORIA
          </button>
          <button
            onClick={() => { setActiveTab('settings'); refreshModels(); }}
            className={`flex-1 flex items-center justify-center gap-2 py-3 text-[11px] font-bold tracking-widest transition-colors border-b-2 ${
              activeTab === 'settings'
                ? 'border-[#e4f27f] text-[#e4f27f] bg-[#e4f27f]/5'
                : 'border-transparent text-zinc-500 hover:text-zinc-300 hover:bg-[#1a1a1a]'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            CONFIG
          </button>
        </div>

        {/* Clause List (only in audit tab) */}
        {activeTab === 'audit' && (
          <div className="flex-1 overflow-y-auto flex flex-col">
            <div className="flex-1 p-3 space-y-1 overflow-y-auto">
              {clauses.map(c => (
                <button
                  key={c.id}
                  onClick={() => { setSelectedClause(c); setAuditView('clause'); }}
                  className={`w-full text-left p-3 border transition-all duration-150 flex items-center gap-3 ${
                    auditView === 'clause' && selectedClause?.id === c.id
                      ? 'bg-[#e4f27f]/5 border-[#e4f27f]/40'
                      : 'bg-transparent border-transparent hover:border-[#3a3a3a] hover:bg-[#141414]'
                  }`}
                >
                  <div className="shrink-0">{getStatusIcon(c.status)}</div>
                  <div className="min-w-0">
                    <p className={`text-[11px] font-bold tracking-widest leading-none ${
                      auditView === 'clause' && selectedClause?.id === c.id ? 'text-[#e4f27f]' : 'text-zinc-300'
                    }`}>CL. {c.clause_number}</p>
                    <p className="text-[10px] text-zinc-600 truncate mt-0.5 font-mono normal-case">{c.title}</p>
                  </div>
                  {auditView === 'clause' && selectedClause?.id === c.id && <ChevronRight className="w-3 h-3 text-[#e4f27f] ml-auto shrink-0" />}
                </button>
              ))}
            </div>
            {/* Extra nav buttons at bottom of sidebar */}
            <div className="border-t border-[#2a2a2a] p-2 space-y-1">
              <button
                onClick={() => setAuditView('info')}
                className={`w-full flex items-center gap-3 p-3 border transition-all ${
                  auditView === 'info'
                    ? 'border-[#e4f27f]/40 bg-[#e4f27f]/5 text-[#e4f27f]'
                    : 'border-transparent text-zinc-500 hover:text-zinc-300 hover:bg-[#141414]'
                }`}
              >
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[11px] font-bold tracking-widest">DADOS DA AUDITORIA</span>
              </button>
              <button
                onClick={() => setAuditView('report')}
                className={`w-full flex items-center gap-3 p-3 border transition-all ${
                  auditView === 'report'
                    ? 'border-[#e4f27f]/40 bg-[#e4f27f]/5 text-[#e4f27f]'
                    : 'border-transparent text-zinc-500 hover:text-zinc-300 hover:bg-[#141414]'
                }`}
              >
                <FileOutput className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[11px] font-bold tracking-widest">GERAR RELATÓRIO</span>
              </button>
            </div>
          </div>
        )}

        {/* Settings placeholder in sidebar */}
        {activeTab === 'settings' && (
          <div className="flex-1 flex items-center justify-center p-4">
            <div className="text-center">
              <Cpu className="w-8 h-8 text-zinc-700 mx-auto mb-2" />
              <p className="text-[10px] text-zinc-600 font-mono normal-case">Configurações do sistema</p>
            </div>
          </div>
        )}

        {/* Footer: active model indicator */}
        <div className="p-3 border-t border-[#2a2a2a] bg-[#0a0a0a]">
          <p className="text-[9px] text-zinc-600 font-mono normal-case mb-0.5">MODELO ATIVO</p>
          <p className="text-[10px] text-zinc-400 font-mono normal-case truncate">
            {currentModelPath ? modelFileName(currentModelPath) : '— não configurado —'}
          </p>
        </div>
      </div>

      {/* ── MAIN CONTENT ── */}
      <div className="flex-1 flex flex-col overflow-hidden bg-[#0a0a0a]">

        {/* ── AUDIT TAB ── */}
        {activeTab === 'audit' && (
          <>
            {/* CLAUSE VIEW */}
            {auditView === 'clause' && (selectedClause ? (
              <div className="flex-1 overflow-y-auto p-8 max-w-3xl mx-auto w-full">

              {/* Clause header */}
              <div className="mb-8 pb-6 border-b border-[#2a2a2a]">
                <h2 className="text-3xl font-bold tracking-widest text-zinc-100">CLAUSULA {selectedClause.clause_number}</h2>
                <h3 className="text-sm text-[#e4f27f] mt-1 font-mono normal-case" style={{ textShadow: '0 0 5px rgba(228,242,127,0.4)' }}>{selectedClause.title}</h3>
                <div className="mt-4 p-4 bg-[#141414] border border-[#2a2a2a] text-zinc-500 text-xs leading-relaxed font-mono normal-case">
                  {selectedClause.description}
                </div>

                {/* ── Evaluation Criteria Panel ── */}
                {CLAUSE_CRITERIA[selectedClause.clause_number] && (
                  <div className="mt-4 border border-[#e4f27f]/20 bg-[#0d0d0d]">
                    <div className="flex items-center gap-2 px-4 py-3 border-b border-[#e4f27f]/15 bg-[#e4f27f]/5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#e4f27f]" />
                      <span className="text-[10px] font-bold tracking-widest text-[#e4f27f]">CRITÉRIOS DE AVALIAÇÃO — ISO 22301:2019</span>
                    </div>
                    <div className="divide-y divide-[#1e1e1e]">
                      {CLAUSE_CRITERIA[selectedClause.clause_number].map(({ subclause, criterion }) => (
                        <div key={subclause} className="flex gap-3 px-4 py-3">
                          <span className="shrink-0 text-[10px] font-bold text-[#e4f27f]/70 font-mono w-8">{subclause}</span>
                          <p className="text-[11px] text-zinc-400 normal-case leading-relaxed font-sans">{criterion}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-6">
                {/* Status */}
                <div>
                  <label className="block text-[11px] font-bold text-zinc-500 mb-2 tracking-widest">STATUS DA AUDITORIA</label>
                  <select
                    value={selectedClause.status}
                    onChange={(e) => {
                      const updated = { ...selectedClause, status: e.target.value };
                      setSelectedClause(updated);
                      handleSave(updated);
                    }}
                    className="w-full bg-[#141414] border border-[#2a2a2a] p-3 text-zinc-200 outline-none focus:border-[#e4f27f] transition-colors text-xs font-bold"
                  >
                    <option value="Pendente">PENDENTE</option>
                    <option value="Conforme">CONFORME</option>
                    <option value="Não Conforme">NÃO CONFORME</option>
                    <option value="Oportunidade de Melhoria">OPORTUNIDADE DE MELHORIA</option>
                  </select>
                </div>

                {/* Notes */}
                <div>
                  <label className="block text-[11px] font-bold text-zinc-500 mb-2 tracking-widest">ANOTAÇÕES OFICIAIS</label>
                  <textarea
                    value={selectedClause.notes}
                    onChange={(e) => setSelectedClause({ ...selectedClause, notes: e.target.value })}
                    onBlur={() => handleSave(selectedClause)}
                    rows={4}
                    className="w-full bg-[#141414] border border-[#2a2a2a] p-3 text-zinc-300 outline-none focus:border-[#e4f27f] transition-colors resize-none font-mono text-xs normal-case"
                    placeholder="Registre as evidências verificadas..."
                  />
                </div>

                {/* Evidence */}
                <div className="border border-[#2a2a2a] bg-[#0f0f0f]">
                  <div className="px-5 py-4 border-b border-[#2a2a2a] flex items-center gap-2">
                    <FileText className="w-4 h-4 text-zinc-600" />
                    <h4 className="text-[11px] font-bold tracking-widest text-zinc-200">EVIDÊNCIA DOCUMENTAL</h4>
                  </div>
                  <div className="p-5">
                    <div className="flex gap-3 items-center">
                      <button
                        onClick={handleSelectEvidence}
                        className="flex items-center gap-2 px-4 py-2.5 bg-[#1a1a1a] hover:bg-[#252525] text-zinc-200 transition-colors border border-[#333] font-bold text-[11px] tracking-widest shrink-0"
                      >
                        <FileSearch className="w-3.5 h-3.5" />
                        SELECIONAR DOCUMENTO
                      </button>
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {selectedClause.evidence_path && (
                          <span className={`shrink-0 text-[9px] font-bold px-1.5 py-0.5 border ${
                            selectedClause.evidence_path.toLowerCase().endsWith('.docx')
                              ? 'border-blue-500/40 text-blue-400 bg-blue-950/30'
                              : 'border-[#e4f27f]/30 text-[#e4f27f] bg-[#e4f27f]/5'
                          }`}>
                            {selectedClause.evidence_path.toLowerCase().endsWith('.docx') ? 'DOCX' : 'PDF'}
                          </span>
                        )}
                        <span className="text-[10px] text-zinc-600 truncate font-mono normal-case">
                          {selectedClause.evidence_path ?? 'nenhum arquivo anexado'}
                        </span>
                      </div>
                    </div>

                    {selectedClause.evidence_path && (
                      <div className="mt-5 pt-5 border-t border-[#2a2a2a]">
                        <button
                          onClick={handleAnalyzeAI}
                          disabled={isAnalyzing}
                          className="w-full flex items-center justify-center gap-3 py-3.5 bg-[#e4f27f] hover:bg-[#d4e26f] disabled:opacity-40 disabled:cursor-not-allowed text-black transition-all font-bold text-xs tracking-widest"
                          style={{ boxShadow: '0 0 12px rgba(228,242,127,0.2)' }}
                        >
                          <BrainCircuit className={`w-4 h-4 ${isAnalyzing ? 'animate-pulse' : ''}`} />
                          {isAnalyzing ? 'IA PROCESSANDO...' : 'ANALISAR EVIDÊNCIA COM IA'}
                        </button>

                        {aiResult && (
                          <div className="mt-4 p-4 bg-[#141414] border border-[#e4f27f]/20">
                            <p className="text-[10px] font-bold text-[#e4f27f] mb-2 tracking-widest">SUGESTÃO DO ASSISTENTE IA</p>
                            <p className="text-zinc-400 text-xs whitespace-pre-wrap font-mono normal-case leading-relaxed">{aiResult}</p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-zinc-700 font-mono text-xs tracking-widest">
                SELECIONE UMA CLÁUSULA PARA INICIAR A AUDITORIA.
              </div>
            ))}

            {/* AUDIT INFO VIEW */}
            {auditView === 'info' && (
              <div className="flex-1 overflow-y-auto p-8 max-w-3xl mx-auto w-full">
                <div className="mb-8 pb-6 border-b border-[#2a2a2a]">
                  <h2 className="text-3xl font-bold tracking-widest text-zinc-100">DADOS DA AUDITORIA</h2>
                  <p className="text-[10px] text-zinc-600 font-mono normal-case mt-1">Informações para compor o relatório oficial</p>
                </div>
                <div className="space-y-5">
                  {([
                    ['EMPRESA / ORGANIZAÇÃO', 'company_name', 'text', 'Nome da empresa auditada'],
                    ['CNPJ', 'cnpj', 'text', '00.000.000/0000-00'],
                    ['AUDITOR RESPONSÁVEL', 'auditor_name', 'text', 'Nome do auditor'],
                    ['CONTATO DO RESPONSÁVEL', 'responsible_contact', 'text', 'E-mail ou telefone'],
                    ['DATA DA AUDITORIA', 'audit_date', 'text', 'DD/MM/AAAA'],
                    ['LOCAL DA AUDITORIA', 'audit_location', 'text', 'Cidade, Estado'],
                  ] as [string, keyof AuditInfo, string, string][]).map(([label, field, type, ph]) => (
                    <div key={field}>
                      <label className="block text-[10px] font-bold text-zinc-600 mb-1.5 tracking-widest">{label}</label>
                      <input
                        type={type}
                        value={auditInfo[field]}
                        onChange={e => setAuditInfo({ ...auditInfo, [field]: e.target.value })}
                        placeholder={ph}
                        className="w-full bg-[#141414] border border-[#2a2a2a] p-3 text-zinc-200 outline-none focus:border-[#e4f27f] transition-colors text-xs font-mono normal-case"
                      />
                    </div>
                  ))}
                  {([
                    ['ESCOPO DA AUDITORIA', 'audit_scope', 'Descreva o escopo, processos e áreas cobertas...'],
                    ['OBJETIVO DA AUDITORIA', 'audit_objective', 'Descreva o objetivo da auditoria...'],
                    ['CONCLUSÃO GERAL', 'general_conclusion', 'Registre a conclusão geral da auditoria...'],
                  ] as [string, keyof AuditInfo, string][]).map(([label, field, ph]) => (
                    <div key={field}>
                      <label className="block text-[10px] font-bold text-zinc-600 mb-1.5 tracking-widest">{label}</label>
                      <textarea
                        rows={3}
                        value={auditInfo[field]}
                        onChange={e => setAuditInfo({ ...auditInfo, [field]: e.target.value })}
                        placeholder={ph}
                        className="w-full bg-[#141414] border border-[#2a2a2a] p-3 text-zinc-300 outline-none focus:border-[#e4f27f] transition-colors resize-none font-mono text-xs normal-case"
                      />
                    </div>
                  ))}
                  <button
                    onClick={handleSaveAuditInfo}
                    className={`flex items-center gap-2 px-6 py-3 font-bold text-[11px] tracking-widest transition-all ${
                      infoSaveStatus === 'saved' ? 'bg-[#e4f27f] text-black'
                      : infoSaveStatus === 'error' ? 'bg-red-600 text-white'
                      : 'bg-[#e4f27f] hover:bg-[#d4e26f] text-black'
                    }`}
                    style={{ boxShadow: '0 0 12px rgba(228,242,127,0.2)' }}
                  >
                    <Save className="w-3.5 h-3.5" />
                    {infoSaveStatus === 'saved' ? '✓ DADOS SALVOS' : infoSaveStatus === 'error' ? '✗ ERRO AO SALVAR' : 'SALVAR DADOS'}
                  </button>
                </div>
              </div>
            )}

            {/* REPORT VIEW */}
            {auditView === 'report' && (
              <div className="flex-1 overflow-y-auto p-8 max-w-3xl mx-auto w-full">
                <div className="mb-8 pb-6 border-b border-[#2a2a2a]">
                  <h2 className="text-3xl font-bold tracking-widest text-zinc-100">GERAR RELATÓRIO</h2>
                  <p className="text-[10px] text-zinc-600 font-mono normal-case mt-1">Compilação de todas as cláusulas e dados da auditoria</p>
                </div>
                {/* Summary */}
                <div className="border border-[#2a2a2a] bg-[#0f0f0f] mb-6">
                  <div className="px-5 py-3 border-b border-[#2a2a2a]">
                    <p className="text-[10px] font-bold text-zinc-500 tracking-widest">RESUMO DAS CLÁUSULAS</p>
                  </div>
                  <div className="p-4 grid grid-cols-2 gap-2">
                    {clauses.map(c => (
                      <div key={c.id} className="flex items-center gap-2 p-2 bg-[#141414]">
                        {getStatusIcon(c.status)}
                        <span className="text-[10px] font-mono normal-case text-zinc-400 truncate">
                          Cl. {c.clause_number} — {c.title}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                {/* Info check */}
                <div className="border border-[#2a2a2a] bg-[#0f0f0f] p-5 mb-6 space-y-1">
                  <p className="text-[10px] font-bold text-zinc-500 tracking-widest mb-3">DADOS INCLUÍDOS NO RELATÓRIO</p>
                  {[
                    ['Empresa', auditInfo.company_name],
                    ['Auditor', auditInfo.auditor_name],
                    ['Data', auditInfo.audit_date],
                    ['Local', auditInfo.audit_location],
                  ].map(([k, v]) => (
                    <div key={k} className="flex gap-3 text-[11px] font-mono normal-case">
                      <span className="text-zinc-600 w-16 shrink-0">{k}:</span>
                      <span className={v ? 'text-zinc-300' : 'text-zinc-700 italic'}>{v || 'não preenchido'}</span>
                    </div>
                  ))}
                  {(!auditInfo.company_name || !auditInfo.auditor_name) && (
                    <p className="text-[10px] text-amber-500 font-mono normal-case mt-2">
                      ⚠ Preencha os Dados da Auditoria para um relatório completo.
                    </p>
                  )}
                </div>
                <button
                  onClick={handleGenerateReport}
                  disabled={isGenerating}
                  className="w-full flex items-center justify-center gap-3 py-4 bg-[#e4f27f] hover:bg-[#d4e26f] disabled:opacity-40 disabled:cursor-not-allowed text-black font-bold text-xs tracking-widest transition-all"
                  style={{ boxShadow: '0 0 12px rgba(228,242,127,0.2)' }}
                >
                  <FileOutput className={`w-4 h-4 ${isGenerating ? 'animate-pulse' : ''}`} />
                  {isGenerating ? 'GERANDO PDF...' : 'GERAR E SALVAR RELATÓRIO (.PDF)'}
                </button>
                {reportStatus && (
                  <div className={`mt-4 p-4 border font-mono text-xs normal-case ${reportStatus.startsWith('Erro') ? 'border-red-500/30 bg-red-950/20 text-red-400' : 'border-[#e4f27f]/20 bg-[#141414] text-zinc-300'}`}>
                    <p className="whitespace-pre-wrap">{reportStatus}</p>
                  </div>
                )}
              </div>
            )}
          </>

        )}

        {/* ── SETTINGS TAB ── */}
        {activeTab === 'settings' && (
          <div className="flex-1 overflow-y-auto p-8 max-w-2xl mx-auto w-full">
            <div className="mb-8 pb-6 border-b border-[#2a2a2a]">
              <h2 className="text-3xl font-bold tracking-widest text-zinc-100">CONFIGURAÇÕES</h2>
              <p className="text-[10px] text-zinc-600 font-mono normal-case mt-1">SYS.CONFIG.IA.ENGINE</p>
            </div>

            {/* Model Selection Section */}
            <div className="border border-[#2a2a2a] bg-[#0f0f0f] mb-6">
              <div className="px-6 py-4 border-b border-[#2a2a2a] flex items-center gap-3">
                <Cpu className="w-4 h-4 text-zinc-500" />
                <h3 className="text-xs font-bold tracking-widest text-zinc-200">MODELO DE LINGUAGEM (GGUF)</h3>
              </div>
              <div className="p-6 space-y-5">

                {/* Current path display */}
                <div>
                  <label className="block text-[10px] font-bold text-zinc-600 mb-2 tracking-widest">CAMINHO DO MODELO ATIVO</label>
                  <div className="bg-[#0a0a0a] border border-[#2a2a2a] p-3 font-mono text-xs normal-case text-zinc-500 break-all min-h-[2.5rem]">
                    {currentModelPath || '— nenhum modelo configurado —'}
                  </div>
                </div>

                {/* Detected models */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-[10px] font-bold text-zinc-600 tracking-widest">MODELOS DETECTADOS NA PASTA models/</label>
                    <button
                      onClick={refreshModels}
                      className="flex items-center gap-1.5 text-[10px] text-zinc-500 hover:text-zinc-200 transition-colors font-bold tracking-widest"
                    >
                      <RefreshCw className={`w-3 h-3 ${isLoadingModels ? 'animate-spin' : ''}`} />
                      ATUALIZAR
                    </button>
                  </div>

                  {availableModels.length === 0 ? (
                    <div className="bg-[#0a0a0a] border border-dashed border-[#2a2a2a] p-4 text-center">
                      <p className="text-[10px] text-zinc-600 font-mono normal-case">
                        Nenhum arquivo .gguf encontrado na pasta <span className="text-zinc-500">models/</span>
                      </p>
                      <p className="text-[10px] text-zinc-700 font-mono normal-case mt-1">
                        Coloque seus modelos na pasta models/ ou selecione manualmente abaixo.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1 max-h-48 overflow-y-auto border border-[#2a2a2a] bg-[#0a0a0a]">
                      {availableModels.map((m) => (
                        <button
                          key={m}
                          onClick={() => setCurrentModelPath(m)}
                          className={`w-full text-left px-4 py-2.5 transition-colors flex items-center gap-3 ${
                            currentModelPath === m
                              ? 'bg-[#e4f27f]/8 border-l-2 border-[#e4f27f]'
                              : 'hover:bg-[#1a1a1a] border-l-2 border-transparent'
                          }`}
                        >
                          <Cpu className={`w-3 h-3 shrink-0 ${currentModelPath === m ? 'text-[#e4f27f]' : 'text-zinc-600'}`} />
                          <span className={`text-[11px] font-mono normal-case truncate ${currentModelPath === m ? 'text-[#e4f27f]' : 'text-zinc-400'}`}>
                            {modelFileName(m)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Manual browse */}
                <div>
                  <label className="block text-[10px] font-bold text-zinc-600 mb-2 tracking-widest">SELECIONAR ARQUIVO MANUALMENTE</label>
                  <button
                    onClick={handleSelectModelFile}
                    className="flex items-center gap-2 px-5 py-2.5 bg-[#1a1a1a] hover:bg-[#252525] text-zinc-300 transition-colors border border-[#333] font-bold text-[11px] tracking-widest"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    PROCURAR ARQUIVO .GGUF
                  </button>
                </div>

                {/* Save button */}
                <div className="pt-2 border-t border-[#1e1e1e]">
                  <button
                    onClick={handleSaveModel}
                    disabled={!currentModelPath}
                    className={`flex items-center gap-2 px-6 py-3 font-bold text-[11px] tracking-widest transition-all disabled:opacity-30 disabled:cursor-not-allowed ${
                      modelSaveStatus === 'saved'
                        ? 'bg-[#e4f27f] text-black'
                        : modelSaveStatus === 'error'
                        ? 'bg-red-600 text-white'
                        : 'bg-[#e4f27f] hover:bg-[#d4e26f] text-black'
                    }`}
                    style={{ boxShadow: currentModelPath ? '0 0 12px rgba(228,242,127,0.2)' : 'none' }}
                  >
                    {modelSaveStatus === 'saved' ? '✓ MODELO SALVO' : modelSaveStatus === 'error' ? '✗ ERRO AO SALVAR' : 'APLICAR MODELO'}
                  </button>
                  <p className="text-[10px] text-zinc-700 font-mono normal-case mt-2">
                    O modelo anterior será descarregado e o novo será usado na próxima análise.
                  </p>
                </div>
              </div>
            </div>

            {/* Info box */}
            <div className="border border-[#2a2a2a] bg-[#0f0f0f] p-5">
              <p className="text-[10px] font-bold text-zinc-500 tracking-widest mb-2">INFORMAÇÕES DO SISTEMA</p>
              <div className="space-y-1 font-mono normal-case text-[10px] text-zinc-600">
                <p>• Modelos suportados: <span className="text-zinc-400">GGUF (llama.cpp)</span></p>
                <p>• Pasta padrão: <span className="text-zinc-400">models/ (relativa ao executável)</span></p>
                <p>• Recomendado: <span className="text-zinc-400">modelos quantizados Q4_K_M ou Q5_K_M</span></p>
                <p>• Contexto: <span className="text-zinc-400">2048 tokens (greedy sampling)</span></p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
