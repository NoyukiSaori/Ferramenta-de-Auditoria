import { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import {
  ShieldCheck, BrainCircuit, FileSearch, FileText,
  CheckCircle, AlertTriangle, AlertCircle, Settings, RefreshCw,
  FolderOpen, ChevronRight, Cpu, FileOutput, Building2, Save, Upload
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

interface Subclause {
  id: number;
  clause_number: string;     // parent clause, e.g. "4"
  subclause_number: string;  // e.g. "4.1"
  criterion: string;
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

export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>('audit');
  const [auditView, setAuditView] = useState<AuditView>('clause');
  const [clauses, setClauses] = useState<Clause[]>([]);
  const [subclauses, setSubclauses] = useState<Subclause[]>([]);
  const [selectedClause, setSelectedClause] = useState<Clause | null>(null);
  const [selectedSubId, setSelectedSubId] = useState<number | null>(null);
  const [aiResults, setAiResults] = useState<Record<number, string>>({});
  const [analyzingSubId, setAnalyzingSubId] = useState<number | null>(null);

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

  // Excel import state
  const [importFilePath, setImportFilePath] = useState<string>('');
  const [importStatus, setImportStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [importMessage, setImportMessage] = useState<string>('');

  useEffect(() => {
    loadClauses();
    loadSubclauses();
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

  const loadSubclauses = async () => {
    try {
      const result: Subclause[] = await invoke('get_subclauses');
      setSubclauses(result);
    } catch (error) {
      console.error('Failed to load subclauses', error);
    }
  };

  // Subclauses belonging to the currently selected parent clause.
  const clauseSubs = selectedClause
    ? subclauses.filter(s => s.clause_number === selectedClause.clause_number)
    : [];
  const activeSub = clauseSubs.find(s => s.id === selectedSubId) ?? clauseSubs[0] ?? null;

  // Derive a parent clause status from its subclauses (worst-case wins).
  const clauseAggregateStatus = (clauseNumber: string): string => {
    const subs = subclauses.filter(s => s.clause_number === clauseNumber);
    if (subs.length === 0) return 'Pendente';
    if (subs.some(s => s.status === 'Não Conforme')) return 'Não Conforme';
    if (subs.some(s => s.status === 'Oportunidade de Melhoria')) return 'Oportunidade de Melhoria';
    if (subs.every(s => s.status === 'Conforme')) return 'Conforme';
    return 'Pendente';
  };

  // Updates the active subclause in local state (for responsive typing).
  const patchActiveSub = (patch: Partial<Subclause>) => {
    if (!activeSub) return;
    setSubclauses(prev => prev.map(s => (s.id === activeSub.id ? { ...s, ...patch } : s)));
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

  const handleSelectImportFile = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: 'Planilha Excel', extensions: ['xlsx'] }],
      });
      if (selected && typeof selected === 'string') {
        setImportFilePath(selected);
        setImportStatus('idle');
        setImportMessage('');
      }
    } catch (error) {
      console.error('Error selecting xlsx file', error);
    }
  };

  const handleImportExcel = async () => {
    if (!importFilePath) return;
    setImportStatus('loading');
    setImportMessage('');
    try {
      const msg: string = await invoke('import_excel', { filePath: importFilePath });
      setImportStatus('success');
      setImportMessage(msg);
      setTimeout(() => setImportStatus('idle'), 3000);
      // Reload subclauses so the updated statuses/notes appear immediately
      await loadSubclauses();
    } catch (error) {
      setImportStatus('error');
      setImportMessage(`Erro: ${error}`);
    }
  };

  // Persist a subclause and update local state without a full reload.
  const handleSaveSub = async (sub: Subclause) => {
    try {
      await invoke('update_subclause_status', {
        id: sub.id,
        status: sub.status,
        notes: sub.notes,
        evidencePath: sub.evidence_path,
      });
      setSubclauses(prev => prev.map(s => (s.id === sub.id ? sub : s)));
    } catch (error) {
      console.error('Failed to update subclause', error);
      alert("Erro ao salvar: " + error);
    }
  };

  const handleSelectEvidence = async () => {
    if (!activeSub) return;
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
        handleSaveSub({ ...activeSub, evidence_path: selected });
      }
    } catch (error) {
      console.error('Error selecting file', error);
    }
  };

  const handleAnalyzeAI = async () => {
    if (!activeSub?.evidence_path) {
      alert("Por favor, anexe uma evidência primeiro.");
      return;
    }
    const subId = activeSub.id;
    setAnalyzingSubId(subId);
    setAiResults(prev => ({ ...prev, [subId]: "CARREGANDO MODELO E ANALISANDO DOCUMENTO...\nIsso pode demorar alguns minutos dependendo do seu hardware." }));
    try {
      const result: string = await invoke('analyze_evidence', {
        evidencePath: activeSub.evidence_path,
        clauseTitle: `${selectedClause?.title ?? ''} — Subcláusula ${activeSub.subclause_number}`,
        criteria: activeSub.criterion,
      });
      setAiResults(prev => ({ ...prev, [subId]: result }));
    } catch (error) {
      setAiResults(prev => ({ ...prev, [subId]: `ERRO NA ANÁLISE: ${error}` }));
    } finally {
      setAnalyzingSubId(null);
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
                  onClick={() => {
                    setSelectedClause(c);
                    const firstSub = subclauses.find(s => s.clause_number === c.clause_number);
                    setSelectedSubId(firstSub ? firstSub.id : null);
                    setAuditView('clause');
                  }}
                  className={`w-full text-left p-3 border transition-all duration-150 flex items-center gap-3 ${
                    auditView === 'clause' && selectedClause?.id === c.id
                      ? 'bg-[#e4f27f]/5 border-[#e4f27f]/40'
                      : 'bg-transparent border-transparent hover:border-[#3a3a3a] hover:bg-[#141414]'
                  }`}
                >
                  <div className="shrink-0">{getStatusIcon(clauseAggregateStatus(c.clause_number))}</div>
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
              <div className="mb-6 pb-6 border-b border-[#2a2a2a]">
                <h2 className="text-3xl font-bold tracking-widest text-zinc-100">CLAUSULA {selectedClause.clause_number}</h2>
                <h3 className="text-sm text-[#e4f27f] mt-1 font-mono normal-case" style={{ textShadow: '0 0 5px rgba(228,242,127,0.4)' }}>{selectedClause.title}</h3>
                <div className="mt-4 p-4 bg-[#141414] border border-[#2a2a2a] text-zinc-500 text-xs leading-relaxed font-mono normal-case">
                  {selectedClause.description}
                </div>
              </div>

              {/* ── Subclause tabs ── */}
              <div className="flex flex-wrap gap-1.5 mb-6">
                {clauseSubs.map(s => {
                  const isActive = activeSub?.id === s.id;
                  return (
                    <button
                      key={s.id}
                      onClick={() => setSelectedSubId(s.id)}
                      className={`flex items-center gap-2 px-3.5 py-2 border text-[11px] font-bold tracking-widest transition-all ${
                        isActive
                          ? 'border-[#e4f27f]/50 bg-[#e4f27f]/10 text-[#e4f27f]'
                          : 'border-[#2a2a2a] bg-[#0f0f0f] text-zinc-500 hover:text-zinc-300 hover:border-[#3a3a3a]'
                      }`}
                    >
                      {getStatusIcon(s.status)}
                      {s.subclause_number}
                    </button>
                  );
                })}
              </div>

              {activeSub ? (
              <div className="space-y-6">
                {/* Active subclause criterion */}
                <div className="border border-[#e4f27f]/20 bg-[#0d0d0d]">
                  <div className="flex items-center gap-2 px-4 py-3 border-b border-[#e4f27f]/15 bg-[#e4f27f]/5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#e4f27f]" />
                    <span className="text-[10px] font-bold tracking-widest text-[#e4f27f]">CRITÉRIO {activeSub.subclause_number} — ISO 22301:2019</span>
                  </div>
                  <div className="px-4 py-3">
                    <p className="text-[12px] text-zinc-300 normal-case leading-relaxed font-sans">{activeSub.criterion}</p>
                  </div>
                </div>

                {/* Status */}
                <div>
                  <label className="block text-[11px] font-bold text-zinc-500 mb-2 tracking-widest">STATUS DA SUBCLÁUSULA {activeSub.subclause_number}</label>
                  <select
                    value={activeSub.status}
                    onChange={(e) => handleSaveSub({ ...activeSub, status: e.target.value })}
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
                    value={activeSub.notes}
                    onChange={(e) => patchActiveSub({ notes: e.target.value })}
                    onBlur={() => { const s = subclauses.find(x => x.id === activeSub.id); if (s) handleSaveSub(s); }}
                    rows={4}
                    className="w-full bg-[#141414] border border-[#2a2a2a] p-3 text-zinc-300 outline-none focus:border-[#e4f27f] transition-colors resize-none font-mono text-xs normal-case"
                    placeholder="Registre as evidências verificadas..."
                  />
                </div>

                {/* Evidence */}
                <div className="border border-[#2a2a2a] bg-[#0f0f0f]">
                  <div className="px-5 py-4 border-b border-[#2a2a2a] flex items-center gap-2">
                    <FileText className="w-4 h-4 text-zinc-600" />
                    <h4 className="text-[11px] font-bold tracking-widest text-zinc-200">EVIDÊNCIA DOCUMENTAL — {activeSub.subclause_number}</h4>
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
                        {activeSub.evidence_path && (
                          <span className={`shrink-0 text-[9px] font-bold px-1.5 py-0.5 border ${
                            activeSub.evidence_path.toLowerCase().endsWith('.docx')
                              ? 'border-blue-500/40 text-blue-400 bg-blue-950/30'
                              : 'border-[#e4f27f]/30 text-[#e4f27f] bg-[#e4f27f]/5'
                          }`}>
                            {activeSub.evidence_path.toLowerCase().endsWith('.docx') ? 'DOCX' : 'PDF'}
                          </span>
                        )}
                        <span className="text-[10px] text-zinc-600 truncate font-mono normal-case">
                          {activeSub.evidence_path ?? 'nenhum arquivo anexado'}
                        </span>
                      </div>
                    </div>

                    {activeSub.evidence_path && (
                      <div className="mt-5 pt-5 border-t border-[#2a2a2a]">
                        <button
                          onClick={handleAnalyzeAI}
                          disabled={analyzingSubId === activeSub.id}
                          className="w-full flex items-center justify-center gap-3 py-3.5 bg-[#e4f27f] hover:bg-[#d4e26f] disabled:opacity-40 disabled:cursor-not-allowed text-black transition-all font-bold text-xs tracking-widest"
                          style={{ boxShadow: '0 0 12px rgba(228,242,127,0.2)' }}
                        >
                          <BrainCircuit className={`w-4 h-4 ${analyzingSubId === activeSub.id ? 'animate-pulse' : ''}`} />
                          {analyzingSubId === activeSub.id ? 'IA PROCESSANDO...' : 'ANALISAR EVIDÊNCIA COM IA'}
                        </button>

                        {aiResults[activeSub.id] && (
                          <div className="mt-4 p-4 bg-[#141414] border border-[#e4f27f]/20">
                            <p className="text-[10px] font-bold text-[#e4f27f] mb-2 tracking-widest">SUGESTÃO DO ASSISTENTE IA</p>
                            <p className="text-zinc-400 text-xs whitespace-pre-wrap font-mono normal-case leading-relaxed">{aiResults[activeSub.id]}</p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              ) : (
                <div className="text-zinc-700 font-mono text-xs tracking-widest py-12 text-center">
                  ESTA CLÁUSULA NÃO POSSUI SUBCLÁUSULAS CADASTRADAS.
                </div>
              )}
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
                    <p className="text-[10px] font-bold text-zinc-500 tracking-widest">RESUMO POR SUBCLÁUSULA</p>
                  </div>
                  <div className="p-4 space-y-4">
                    {clauses.map(c => {
                      const subs = subclauses.filter(s => s.clause_number === c.clause_number);
                      return (
                        <div key={c.id}>
                          <div className="flex items-center gap-2 mb-2">
                            {getStatusIcon(clauseAggregateStatus(c.clause_number))}
                            <span className="text-[10px] font-bold tracking-widest text-zinc-300">CL. {c.clause_number} — {c.title}</span>
                          </div>
                          <div className="grid grid-cols-2 gap-2 pl-2">
                            {subs.map(s => (
                              <div key={s.id} className="flex items-center gap-2 p-2 bg-[#141414]">
                                {getStatusIcon(s.status)}
                                <span className="text-[10px] font-mono normal-case text-zinc-400 truncate">
                                  {s.subclause_number} — {s.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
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

            {/* Excel Import Section */}
            <div className="border border-[#2a2a2a] bg-[#0f0f0f] mb-6">
              <div className="px-6 py-4 border-b border-[#2a2a2a] flex items-center gap-3">
                <Upload className="w-4 h-4 text-zinc-500" />
                <h3 className="text-xs font-bold tracking-widest text-zinc-200">IMPORTAR PLANILHA EXCEL</h3>
              </div>
              <div className="p-6 space-y-5">
                <p className="text-[10px] text-zinc-600 font-mono normal-case">
                  Importa dados do arquivo .xlsx de auditoria para preencher automaticamente o status e anotações de cada subcláusula.
                </p>
                <div>
                  <label className="block text-[10px] font-bold text-zinc-600 mb-2 tracking-widest">ARQUIVO SELECIONADO</label>
                  <div className="bg-[#0a0a0a] border border-[#2a2a2a] p-3 font-mono text-xs normal-case text-zinc-500 break-all min-h-[2.5rem]">
                    {importFilePath || '— nenhum arquivo selecionado —'}
                  </div>
                </div>
                <button
                  onClick={handleSelectImportFile}
                  className="flex items-center gap-2 px-5 py-2.5 bg-[#1a1a1a] hover:bg-[#252525] text-zinc-300 transition-colors border border-[#333] font-bold text-[11px] tracking-widest"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  SELECIONAR PLANILHA (.XLSX)
                </button>
                <div className="pt-2 border-t border-[#1e1e1e]">
                  <button
                    onClick={handleImportExcel}
                    disabled={!importFilePath || importStatus === 'loading'}
                    className={`flex items-center gap-2 px-6 py-3 font-bold text-[11px] tracking-widest transition-all disabled:opacity-30 disabled:cursor-not-allowed ${
                      importStatus === 'success' ? 'bg-[#e4f27f] text-black'
                      : importStatus === 'error' ? 'bg-red-600 text-white'
                      : 'bg-[#e4f27f] hover:bg-[#d4e26f] text-black'
                    }`}
                    style={{ boxShadow: importFilePath ? '0 0 12px rgba(228,242,127,0.2)' : 'none' }}
                  >
                    <Upload className={`w-3.5 h-3.5 ${importStatus === 'loading' ? 'animate-pulse' : ''}`} />
                    {importStatus === 'loading' ? 'IMPORTANDO...'
                      : importStatus === 'success' ? '✓ IMPORTADO'
                      : importStatus === 'error' ? '✗ ERRO'
                      : 'IMPORTAR DADOS'}
                  </button>
                </div>
                {importMessage && (
                  <div className={`p-3 border font-mono text-[10px] normal-case ${
                    importStatus === 'error'
                      ? 'border-red-500/30 bg-red-950/20 text-red-400'
                      : 'border-[#e4f27f]/20 bg-[#141414] text-zinc-400'
                  }`}>
                    {importMessage}
                  </div>
                )}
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
