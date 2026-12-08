// JavaScript — valores permitidos (spec 5.3 / plano: Global Constraints)

export const ENUMS = {
  nivel: ['Júnior', 'Pleno', 'Sênior', 'SSr (Semi-sênior)', 'Estágio', 'Não especificado'],
  status: ['Aberto', 'Pendente', 'Encerrado'],
  etapa: ['Inscrição', 'Teste / Desafio', 'Entrevista RH', 'Entrevista Técnica',
    'Entrevista Gestor / Final', 'Documentos / Proposta', 'Banco de Talentos', 'Encerrado'],
  tipo_vaga: ['fraude', 'compliance', 'automacao', 'engenharia', 'dados_bi', 'games', 'bizops',
    'financas', 'ponte', 'outros'],
  cv_lang: ['PT', 'EN'],
  action_tipo: ['inscricao', 'teste', 'mensagem', 'perfil', 'acompanhar', 'agenda'],
  lead_status: ['nova', 'candidatada', 'descartada', 'expirada'],
  project_status: ['planejado', 'ativo', 'concluido', 'pausado', 'arquivado'],
  periodo: ['dia', 'mes'],
};

export function assertEnum(name, value) {
  const allowed = ENUMS[name];
  if (!allowed) throw new Error(`Lista desconhecida: ${name}`);
  if (!allowed.includes(value)) {
    throw new Error(`Valor inválido para ${name}: ${value}. Permitidos: ${allowed.join(', ')}`);
  }
}
