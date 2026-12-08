// JavaScript — classificação do tipo de vaga pelo cargo (regex copiado do Painel de Candidaturas)

export const TIPOS_VAGA = {
  automacao: { label: 'Automação e processos', cv: 'CV_AUTOMACAO_PROCESSOS', rx: /automa|\brpa\b|power platform|power automate|processos?\b|melhoria continua|business process/ },
  engenharia: { label: 'Engenharia de dados', cv: 'CV_ENGENHARIA_DADOS', rx: /engenh\w* de dados|data engineer|analytics engineer|\betl\b|pipeline|python developer|desenvolvedor python|back-?end/ },
  fraude: { label: 'Fraude e risco', cv: 'CV_FRAUDE_RISCO', rx: /fraud|fraude|risco|risk|investiga|chargeback|antifraude|sanctions|fincrime|\bkyc\b|seguranca|validacao de modelos/ },
  dados_bi: { label: 'Dados e BI', cv: 'CV_DADOS_BI', rx: /dados|\bdata\b|\bbi\b|business intelligence|analytics|analitic|inteligencia|power bi|reporting|relatorios|insights/ },
  games: { label: 'Games e produto', cv: 'CV_GAME_ANALYTICS', rx: /\bgames?\b|jogos?|gaming|product (data )?analyst|product analytics|analista de produto/ },
  bizops: { label: 'Operações e BizOps', cv: 'CV_BIZOPS_OPERACOES', rx: /operac|operations|\bops\b|bizops|revops|comercial|pricing|precific|negocios|business analyst|estrategia|performance|growth|\bcrm\b|vendas|marketing|founders?|associate/ },
  compliance: { label: 'Compliance e controles', cv: 'CV_COMPLIANCE_DADOS', rx: /compliance|integridade|controles internos|auditor|auditoria|regulat|\bpld\b|lavagem|privacidade|\bgrc\b/ },
  financas: { label: 'Finanças e controladoria', cv: 'CV_GERAL', rx: /financ|fp&a|controlad|contabil|fiscal|tesouraria|orcament|credito|cobranca|faturamento|custos/ },
  ponte: { label: 'Trilha ponte', cv: 'CV_GERAL', rx: null },
  outros: { label: 'Outros', cv: 'CV_GERAL', rx: null },
};

// Ordem de teste: o primeiro tipo que combina vence (igual ao Painel)
const EVAL = ['games', 'automacao', 'engenharia', 'compliance', 'fraude', 'bizops', 'dados_bi', 'financas'];

export function tipoOf(cargo) {
  const s = String(cargo ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return EVAL.find((k) => TIPOS_VAGA[k].rx.test(s)) ?? 'outros';
}
