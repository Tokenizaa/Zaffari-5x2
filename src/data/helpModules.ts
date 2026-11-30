export interface HelpModule {
  id: number;
  shortTitle: string;
  title: string;
  objective: string;
  summary: string;
  screenshotSrc: string;
  screenshotAlt: string;
  screenshotCaption: string;
  steps: string[];
  attentionNotes: string[];
  videoStartSeconds: number;
  videoTimestampLabel: string;
}

export interface VideoChapter {
  moduleId: number;
  title: string;
  timestamp: string;
  startSeconds: number;
  endSeconds: number;
  narrationText: string;
}

const chapterData = [
  {
    title: 'Visão geral e proveniência dos dados',
    narrationText: 'Bem-vindo ao Zaffari 5x2. A plataforma converte escalas atuais do modelo 6x1 para propostas 5x2 diretamente no navegador, separando dados oficiais das lojas, dados importados, ajustes manuais e resultados do motor.',
  },
  {
    title: 'Seleção das 47 unidades e horários',
    narrationText: 'Na tela Gerar escala, selecione qualquer uma das 42 lojas Zaffari e Bourbon ou 5 unidades Cestto. O painel mostra os horários comerciais individuais de segunda a sábado, domingos e feriados.',
  },
  {
    title: 'Período e regras de folgas',
    narrationText: 'Defina a data inicial e use os atalhos de 7, 14, 28 ou 35 dias. O sistema apresenta as regras de jornada configuradas e aplica a regra operacional de folgas não consecutivas.',
  },
  {
    title: 'Importação e mapeamento de planilhas',
    narrationText: 'Baixe a planilha padrão ou importe um arquivo Excel ou CSV. Você pode mapear colunas fora de ordem, conferir registros válidos e corrigir horários ou intervalos diretamente na pré-visualização antes de confirmar.',
  },
  {
    title: 'Cadastro manual e restrições individuais',
    narrationText: 'Na aba Funcionários, adicione, edite ou duplique colaboradores manualmente, configurando restrições como somente manhã, não trabalha aos domingos e datas de indisponibilidade justificada.',
  },
  {
    title: 'Configurações da loja, feriados e setores',
    narrationText: 'Em Configurações, ajuste horários comerciais isolados da unidade, cadastre datas especiais e defina o mínimo e ideal de funcionários ativos por setor e faixa horária.',
  },
  {
    title: 'Execução do motor 5x2 e teste demonstrativo',
    narrationText: 'Escolha o critério de otimização e clique em Gerar nova escala, ou utilize o botão de teste demonstrativo para validar com dados fictícios isolados como o motor aponta déficits operacionais.',
  },
  {
    title: 'Análise de resultados, cobertura e validações',
    narrationText: 'Na tela Resultados, navegue pelas abas Escala 5x2, Cobertura, Comparativo e Explicabilidade, Validações e Sessão. Cada déficit de faixa horária ou violação é listado com clareza.',
  },
  {
    title: 'Edição manual da grade com revalidação',
    narrationText: 'Clicando em qualquer célula da grade, você ajusta turnos ou folgas manualmente e visualiza na hora o impacto em violações trabalhistas, folgas consecutivas e cobertura mínima.',
  },
  {
    title: 'Exportação final em Excel e PDF',
    narrationText: 'Para concluir, clique em Exportar escala e escolha Baixar em Excel, com 5 abas completas, ou Baixar em PDF semanal pronto para conferência na loja.',
  },
] as const;

export const VIDEO_CHAPTERS: VideoChapter[] = chapterData.map((chapter, index) => {
  const startSeconds = index * 18;
  const endSeconds = startSeconds + 18;
  const mm = String(Math.floor(startSeconds / 60)).padStart(2, '0');
  const ss = String(startSeconds % 60).padStart(2, '0');
  return {
    moduleId: index + 1,
    ...chapter,
    timestamp: `${mm}:${ss}`,
    startSeconds,
    endSeconds,
  };
});

const moduleContent: Array<{
  shortTitle: string;
  objective: string;
  summary: string;
  steps: string[];
  attentionNotes: string[];
  screenshotAlt: string;
  screenshotCaption: string;
}> = [
  {
    shortTitle: 'Visão geral',
    objective: 'Entender o fluxo do sistema e a origem dos dados utilizados.',
    summary: 'O Zaffari 5x2 organiza a conversão de escalas em um fluxo local: selecionar a unidade, informar o período, carregar ou cadastrar funcionários, configurar a operação, gerar a proposta e conferir o resultado. Dados demonstrativos devem permanecer identificados como fictícios.',
    steps: ['Abra Gerar escala pela navegação lateral.', 'Confira se a unidade e a origem dos dados correspondem ao cenário que deseja analisar.', 'Siga as etapas de configuração antes de executar o motor.', 'Ao terminar, confira o status da geração e as validações.'],
    attentionNotes: ['O modo demonstrativo usa dados fictícios e não representa uma escala real de loja.', 'Os dados da sessão ficam no navegador; exporte os resultados antes de recarregar ou fechar a página.'],
    screenshotAlt: 'Tela inicial do Zaffari 5x2 com a visão geral do fluxo.',
    screenshotCaption: 'Visão geral do fluxo operacional e dos módulos da aplicação.',
  },
  {
    shortTitle: 'Unidade e horários',
    objective: 'Selecionar uma unidade e conferir seus horários de funcionamento.',
    summary: 'Cada unidade possui horários próprios. Confira os horários de segunda a sábado, domingo e feriados antes de gerar a escala. Datas especiais podem substituir o horário semanal padrão.',
    steps: ['Na tela Gerar escala, selecione a unidade desejada.', 'Confira o painel de horários comerciais exibido.', 'Se houver divergência, abra Configurações e ajuste a unidade correspondente.', 'Verifique também os horários especiais do período.'],
    attentionNotes: ['Não presuma que todas as lojas possuem o mesmo horário.', 'Horário de funcionamento da loja não é a jornada individual do funcionário.'],
    screenshotAlt: 'Seletor de unidade e painel de horários de funcionamento.',
    screenshotCaption: 'A unidade selecionada possui configuração operacional independente.',
  },
  {
    shortTitle: 'Período e regras',
    objective: 'Definir o intervalo de datas e compreender as regras aplicadas.',
    summary: 'Informe as datas inicial e final ou utilize os atalhos de duração disponíveis. Confira a jornada semanal, limites diários, descansos e regras individuais antes de executar a geração.',
    steps: ['Informe a data inicial.', 'Selecione a duração ou informe a data final.', 'Revise os parâmetros de jornada e os critérios de otimização.', 'Confirme se as restrições obrigatórias estão configuradas antes de gerar.'],
    attentionNotes: ['O período informado deve ser conferido como intervalo inclusivo.', 'A regra operacional deste produto exige duas folgas não consecutivas por semana.', 'Regras em transição ou pendentes de validação jurídica não devem ser tratadas como homologadas; confirme o enquadramento com o jurídico e a CCT/ACT aplicável.'],
    screenshotAlt: 'Configuração do período e das regras de geração.',
    screenshotCaption: 'Período de planejamento e critérios configuráveis.',
  },
  {
    shortTitle: 'Importação',
    objective: 'Importar funcionários de uma planilha e revisar os dados antes da confirmação.',
    summary: 'A importação aceita arquivos XLSX e CSV. O mapeamento permite associar colunas da planilha aos campos do sistema e revisar registros antes de adicioná-los ao cenário.',
    steps: ['Baixe o modelo padrão se precisar de uma referência.', 'Selecione o arquivo XLSX ou CSV.', 'Revise o mapeamento automático das colunas e ajuste o que estiver incorreto.', 'Corrija nomes, setores, horários e intervalos sinalizados.', 'Confirme a importação somente depois de revisar a pré-visualização.'],
    attentionNotes: ['Arquivos XLS legados podem precisar ser salvos novamente como XLSX ou CSV.', 'Não confirme registros com horários ou setores incorretos.', 'Verifique duplicidades antes de incorporar os dados.'],
    screenshotAlt: 'Área de importação e mapeamento de planilha.',
    screenshotCaption: 'Pré-visualização e conferência dos dados importados.',
  },
  {
    shortTitle: 'Funcionários',
    objective: 'Cadastrar e manter os dados individuais dos colaboradores.',
    summary: 'A área Funcionários permite cadastrar, editar e duplicar registros. As restrições individuais influenciam quais turnos podem ser atribuídos a cada pessoa.',
    steps: ['Abra Funcionários na navegação lateral.', 'Adicione um colaborador ou selecione um registro existente.', 'Informe setor, jornada, entrada, saída e intervalo habituais.', 'Configure restrições de turno, domingos e indisponibilidades quando existirem.', 'Salve e revise os dados antes de gerar a escala.'],
    attentionNotes: ['Não invente disponibilidade, jornada ou restrições para preencher campos.', 'A restrição somente manhã exige entrada até 09:30 e saída até 17:30 no motor atual.', 'Confira a carga semanal e a jornada diária contratual.'],
    screenshotAlt: 'Cadastro e edição de funcionários.',
    screenshotCaption: 'Cadastro de colaboradores e restrições individuais.',
  },
  {
    shortTitle: 'Configurações',
    objective: 'Configurar horários, datas especiais, setores e demanda operacional.',
    summary: 'As configurações definem a operação que o motor precisa atender: funcionamento da unidade e necessidade mínima e ideal de funcionários por setor, dia e faixa horária.',
    steps: ['Abra Configurações.', 'Selecione a unidade que deseja configurar.', 'Revise horários de funcionamento e datas especiais.', 'Confira os setores existentes e suas faixas de demanda.', 'Informe mínimos e ideais com base em dados operacionais confirmados.'],
    attentionNotes: ['Não invente demanda mínima para preencher lacunas.', 'Setores sem demanda configurada não permitem atestar cobertura.', 'Alterações de uma unidade não devem modificar a configuração de outra.'],
    screenshotAlt: 'Configurações de horários, datas especiais e setores.',
    screenshotCaption: 'Parâmetros operacionais individualizados por unidade.',
  },
  {
    shortTitle: 'Gerar escala',
    objective: 'Executar o motor 5x2 e entender os critérios de otimização.',
    summary: 'O motor distribui folgas e turnos considerando as restrições individuais, o horário da unidade e a demanda dos setores. Os critérios alteram prioridades de otimização, não as restrições obrigatórias.',
    steps: ['Confirme unidade, período, funcionários e configurações.', 'Escolha o critério de otimização.', 'Execute Gerar nova escala.', 'Aguarde o processamento e abra Resultados.', 'Se o sistema indicar inviabilidade ou dados insuficientes, revise os conflitos apresentados em vez de ignorá-los.'],
    attentionNotes: ['Folgas não consecutivas e restrições individuais são regras rígidas.', 'Uma escala gerada não é automaticamente uma escala aprovada.', 'O modo demonstrativo utiliza dados fictícios isolados.'],
    screenshotAlt: 'Tela de execução do motor de geração de escala.',
    screenshotCaption: 'Execução do motor e seleção de estratégia.',
  },
  {
    shortTitle: 'Resultados e cobertura',
    objective: 'Interpretar a escala, a cobertura por faixa horária e as validações.',
    summary: 'A tela Resultados apresenta a escala diária, cobertura operacional, comparativos e validações. Verifique os déficits por setor e horário, além das restrições individuais e de jornada.',
    steps: ['Abra a grade da escala e confira cada colaborador.', 'Acesse Cobertura e identifique faixas com déficit ou excedente.', 'Revise Comparativo e Explicabilidade para entender as escolhas do motor.', 'Abra Validações e trate cada ocorrência antes de aprovar.', 'Confirme o status geral da geração.'],
    attentionNotes: ['Média de cobertura não substitui a análise dos déficits por faixa.', 'Escala incompleta ou inválida não deve ser apresentada como homologada.', 'Dados demonstrativos não comprovam a operação de uma unidade real.'],
    screenshotAlt: 'Tela de resultados com indicadores e cobertura.',
    screenshotCaption: 'Resultados da geração, cobertura e validações.',
  },
  {
    shortTitle: 'Edição manual',
    objective: 'Ajustar uma atribuição e verificar novamente o impacto das alterações.',
    summary: 'A grade permite ajustes manuais. Cada alteração deve ser revalidada para que folgas, jornadas, restrições individuais e cobertura continuem consistentes.',
    steps: ['Na grade de resultados, selecione a célula que deseja editar.', 'Altere o turno ou a folga conforme a necessidade confirmada.', 'Confira os indicadores e mensagens de validação atualizados.', 'Não marque como aprovada uma escala que apresente violações ou déficits não resolvidos.'],
    attentionNotes: ['A edição manual não pode contornar as restrições obrigatórias.', 'Revalide a escala inteira depois de mudanças que afetem a cobertura ou a sequência de dias.'],
    screenshotAlt: 'Grade de escala com edição manual.',
    screenshotCaption: 'Edição de uma atribuição e conferência das validações.',
  },
  {
    shortTitle: 'Exportação',
    objective: 'Exportar os resultados para conferência e arquivo.',
    summary: 'A aplicação permite exportar a escala em Excel ou PDF. Confira o status, as validações e a origem dos dados antes de distribuir o arquivo.',
    steps: ['Abra Resultados e confira a versão final que deseja exportar.', 'Revise o status da escala e os déficits identificados.', 'Abra Exportar escala.', 'Escolha Excel ou PDF.', 'Guarde o arquivo exportado, pois a sessão local pode ser perdida ao recarregar o navegador.'],
    attentionNotes: ['Não apresente uma escala inválida ou incompleta como aprovada.', 'O arquivo deve manter a identificação da origem dos dados e o status de validação.', 'A exportação não substitui a conferência operacional e jurídica.'],
    screenshotAlt: 'Opções de exportação da escala em Excel e PDF.',
    screenshotCaption: 'Exportação dos resultados para conferência.',
  },
];

export const HELP_MODULES: HelpModule[] = moduleContent.map((module, index) => {
  const chapter = VIDEO_CHAPTERS[index];
  const moduleNumber = String(index + 1).padStart(2, '0');
  return {
    id: index + 1,
    title: chapter.title,
    ...module,
    screenshotSrc: `/tutorial/modules/modulo-${moduleNumber}-${[
      'visao-geral',
      'unidade-horarios',
      'periodo-regras',
      'importacao-planilha',
      'funcionarios',
      'configuracoes',
      'execucao-motor',
      'resultados-cobertura',
      'edicao-manual',
      'exportacao',
    ][index]}.png`,
    videoStartSeconds: chapter.startSeconds,
    videoTimestampLabel: chapter.timestamp,
  };
});
