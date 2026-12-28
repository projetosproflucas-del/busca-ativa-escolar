/* Permanência Ativa — módulos 28/12/2026 (leitor, mediação professores,
   Posso ajudar, LGPD, liderança, saída segura, chat, controle, calendário
   de horários, contato WhatsApp/ligação, textos editáveis, Sim/Não). */
const xList = k => Array.isArray(state?.[k]) ? state[k] : null;
const xNeed = el => { el.innerHTML = `<div class="card"><h3>⏳ Falta rodar o SQL novo</h3>
  <p>Esta tela precisa da atualização do banco de 28/12. Rode <b>uma vez</b> o arquivo
  <b>CORRIGIR-portal-pais.sql</b> inteiro no Supabase (SQL Editor → colar → Correr) e atualize a página.</p></div>`; };
const xMe = () => profile?.name || profile?.email || 'escola';
const xTeachers = () => (state.profiles || []).filter(p => p.role === 'professor');
const xTeacherNames = () => [...new Set([...xTeachers().map(p => p.name || p.email),
  ...(xList('scheduleEntries') || []).map(e => e.teacher_name),
  ...(xList('teacherMediations') || []).map(e => e.teacher_name)].filter(Boolean))].sort();
const xClassOpts = sel => sortClasses(state.classes.filter(c => c.year === ui.year && classInUnit(c)))
  .map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(classLabelShift(c))}</option>`).join('');
const xStudentOpts = sel => state.students.filter(s => studentInUnit(s.id))
  .sort((a, b) => a.name.localeCompare(b.name))
  .map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)} (${esc(classLabel(studentClass(s.id).c))})</option>`).join('');
async function xSave(table, row) { const r = await insert(table, [row]); await loadData(); return r; }
const paPeople = () => {
  const src = Array.isArray(state?.chatDirectory) && state.chatDirectory.length
    ? state.chatDirectory : (state?.profiles || []);
  return src.filter(x => x.id !== profile?.id && x.active !== false &&
    !['protecao','responsavel'].includes(x.role))
    .sort((a,b)=>(a.name||a.email||'').localeCompare(b.name||b.email||''));
};
const paPersonName = id => { const x=[...(state?.chatDirectory||[]),...(state?.profiles||[])]
  .find(y=>y.id===id); return x ? (x.name||x.email) : 'equipe'; };
const paNorm = x => String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function paAttemptsHtml() {
  const all=xList('contactAttempts')||[], today=all.filter(a=>(a.created_at||'').slice(0,10)===ui.date);
  const days=[...Array(7)].map((_,i)=>{const d=new Date(ui.date+'T12:00:00');d.setDate(d.getDate()-(6-i));
    const iso=d.toISOString().slice(0,10);return {iso,label:fmtDate(iso).slice(0,5),
      n:all.filter(a=>(a.created_at||'').slice(0,10)===iso).length};});
  const max=Math.max(1,...days.map(d=>d.n));
  const byChannel=c=>today.filter(a=>a.channel===c).length;
  return `<div class="card" id="pa-panel-tentativas"><h4>📞 Painel de tentativas de contato</h4>
  <p><button id="paAttToggle" data-ctl-toggle="tentativas">${paCtlOpen('tentativas')?'Ocultar gráfico e tabela':'Ver gráfico e tabela'} — hoje: <b>${today.length}</b> tentativa(s)</button>
  <span class="muted">💬 WhatsApp ${byChannel('whatsapp')} · 📞 ligação ${byChannel('ligacao')} · total registrado ${all.length}</span></p>
  ${paCtlOpen('tentativas')?`<h5>Quantitativo — últimos 7 dias</h5>
    ${days.map(d=>`<div class="bar-row"><span>${d.label}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.round(d.n/max*100)}%"></div></div><b>${d.n}</b></div>`).join('')}
    <h5>Tentativas de ${fmtDate(ui.date)} (${today.length})</h5>
    <div style="overflow:auto"><table><tr><th>Hora</th><th>Aluno</th><th>Turma</th><th>Canal</th><th>Onde</th><th>Quem tentou</th></tr>
    ${today.map(a=>{const st=studentById(a.student_id);return `<tr><td>${fmtDateTime(a.created_at)}</td>
      <td><b>${esc(st?.name||'')}</b></td><td>${esc(classLabel(studentClass(a.student_id).c))}</td>
      <td>${a.channel==='ligacao'?'📞 Ligação':'💬 WhatsApp'}</td><td>${esc(a.context||'')}</td>
      <td>${esc(paPersonName(a.created_by))}</td></tr>`}).join('')||'<tr><td colspan="6">Nenhuma tentativa hoje.</td></tr>'}</table></div>`:''}
  </div>`;
}
function paBindAttempts(el){const b=el.querySelector('#paAttToggle');if(b)b.onclick=()=>{ui.showAttempts=!ui.showAttempts;renderSchool();};}

/* Cards clicáveis do Painel de controle — gráfico 7 dias + tabela,
   mesmo padrão do card de Tentativas (pedido de Lil 28/12). */
const paCtlOpen = key => ui.ctlPanel === key ||
  (key === 'tentativas' && ui.ctlPanel === undefined && !!ui.showAttempts);
const paDays7 = countFn => [...Array(7)].map((_, i) => {
  const d = new Date(ui.date + 'T12:00:00'); d.setDate(d.getDate() - (6 - i));
  const iso = d.toISOString().slice(0, 10);
  return { iso, label: fmtDate(iso).slice(0, 5), n: countFn(iso) };
});
const paBars = days => { const max = Math.max(1, ...days.map(d => d.n));
  return days.map(d => `<div class="bar-row"><span>${d.label}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.round(d.n/max*100)}%"></div></div><b>${d.n}</b></div>`).join(''); };
function paStatPanel(key, title, summary, days, tableTitle, headers, rowsHtml, emptyMsg) {
  const open = paCtlOpen(key);
  return `<div class="card" id="pa-panel-${key}"><h4>${title}</h4>
  <p><button data-ctl-toggle="${key}">${open ? 'Ocultar gráfico e tabela' : 'Ver gráfico e tabela'}</button>
  <span class="muted">${summary}</span></p>
  ${open ? `<h5>Quantitativo — últimos 7 dias</h5>${paBars(days)}
    <h5>${tableTitle}</h5>
    <div style="overflow:auto"><table><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr>
    ${rowsHtml || `<tr><td colspan="${headers.length}">${emptyMsg}</td></tr>`}</table></div>` : ''}
  </div>`;
}
function paBindCtlPanels(el) {
  const toggle = key => { const opening = !paCtlOpen(key);
    ui.ctlPanel = opening ? key : ''; ui.showAttempts = opening && key === 'tentativas';
    renderSchool();
    if (opening) setTimeout(() => document.querySelector('#pa-panel-' + key)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); };
  el.querySelectorAll('[data-ctl-toggle]').forEach(b => b.onclick = () => toggle(b.dataset.ctlToggle));
  el.querySelectorAll('[data-ctl-card]').forEach(c => { c.title = 'Toque para gráfico e tabela';
    c.onclick = () => toggle(c.dataset.ctlCard); });
}


/* ---------- Textos automáticos editáveis + sem link do portal ---------- */
const PA_TEMPLATES = {
  falta: 'Olá, {responsavel}! Aqui é da {escola}. Informamos que {aluno}, da turma {turma}, faltou hoje ({data}). Pedimos, por gentileza, que justifique a falta pelo telefone {telefone}.',
  saida_segura: 'Olá, {responsavel}! Aqui é da {escola}. {aluno} ({turma}) não está se sentindo bem ({motivo}). Você pode vir buscar? Registramos o contato às {hora}.',
  alerta: 'Olá, {responsavel}! Aqui é da {escola}. Precisamos conversar sobre a frequência de {aluno} ({turma}): {detalhe}. Por favor, entre em contato com a escola.'
};
function paTemplate(key, vars) {
  const saved = (xList('messageTemplates') || []).find(t => t.key === key);
  let txt = saved?.body || PA_TEMPLATES[key] || '';
  Object.entries(vars || {}).forEach(([k, v]) => { txt = txt.replaceAll('{' + k + '}', v ?? ''); });
  return txt + brandSignature();
}
function paVars(s, cls, extra) {
  return { responsavel: s?.guardian_name || 'responsável', aluno: s?.name || '', turma: classLabel(cls || studentClass(s?.id).c),
    escola: state.settings.school_name || 'escola', telefone: state.settings.school_phone || 'da escola',
    data: fmtDate(ui.date), hora: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), ...(extra || {}) };
}

/* ---------- Tentativa de contato (WhatsApp/ligação) + botão ligar ---------- */
async function paContactAttempt(studentId, channel, phone, context) {
  if (!studentId || !schoolSession) return;
  try { await insertMinimal('contact_attempts', [{ student_id: studentId, channel,
    phone: digits(phone), context: context || ui.view }]); } catch {}
}
const paStudentByPhone = phone => { const d = digits(phone);
  return state?.students?.find(s => digits(s.guardian_phone) && d.endsWith(digits(s.guardian_phone))); };
function paEnhanceContacts(root) {
  (root || document).querySelectorAll('a[href*="wa.me/"]').forEach(a => {
    if (a.dataset.paDone) return; a.dataset.paDone = '1';
    const phone = (a.href.match(/wa\.me\/(\d+)/) || [])[1] || '';
    const tel = document.createElement('a');
    tel.href = 'tel:+' + phone; tel.dataset.paTel = phone;
    tel.innerHTML = '<button type="button" class="secondary">📞 Ligar</button>';
    a.after(tel);
    a.addEventListener('click', async e => {
      const stu = paStudentByPhone(phone);
      paContactAttempt(stu?.id, 'whatsapp', phone);
      // Link Sim/Não: cria token e acrescenta à mensagem antes de abrir.
      if (stu && !a.dataset.paToken && schoolSession) {
        e.preventDefault();
        try {
          const token = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
          await insertMinimal('response_tokens', [{ token, student_id: stu.id, context: ui.view }]);
          const u = new URL(a.href);
          const base = APP_PUBLIC_URL + '/?resposta=' + token;
          u.searchParams.set('text', (u.searchParams.get('text') || '') +
            `\n\nVocê confirma o recebimento? Toque em uma opção:\n✅ Sim: ${base}&v=sim\n❌ Não: ${base}&v=nao`);
          a.href = u.toString(); a.dataset.paToken = '1';
        } catch {}
        window.open(a.href, '_blank');
      }
    });
    tel.addEventListener('click', () => paContactAttempt(paStudentByPhone(phone)?.id, 'ligacao', phone));
  });
}
new MutationObserver(() => { if (state && schoolSession) paEnhanceContacts(document); })
  .observe(document.documentElement, { childList: true, subtree: true });

/* Página pública Sim/Não (sem login) */
(function paAnswerPage() {
  const q = new URLSearchParams(location.search);
  if (!q.get('resposta')) return;
  const v = q.get('v') === 'nao' ? 'nao' : 'sim';
  document.addEventListener('DOMContentLoaded', async () => {
    document.body.innerHTML = `<main style="max-width:520px;margin:8vh auto;padding:1rem;font-family:system-ui">
      <div class="card" style="text-align:center"><img src="logo.webp" style="max-width:180px" alt="">
      <h2>${v === 'sim' ? '✅ Confirmação registrada' : '❌ Resposta registrada'}</h2>
      <p id="paAns">Enviando sua resposta para a escola…</p></div></main>`;
    try {
      const r = await rpc('answer_response', { p_token: q.get('resposta'), p_answer: v });
      document.querySelector('#paAns').textContent = r?.ok
        ? 'Obrigado! A escola já recebeu seu retorno. Pode fechar esta página.'
        : 'Este link já foi respondido ou expirou. Fale com a escola pelo telefone.';
    } catch { document.querySelector('#paAns').textContent = 'Não foi possível enviar agora. Tente de novo ou fale com a escola.'; }
  });
})();

/* ---------- 1) Leitor inteligente da chamada ---------- */
/* Leitor SIMPLES (regra de Lil 28/12 noite): nome + QUALQUER marcação.
   Matrícula, situação, total e números do cabeçalho são ignorados.
   Vale SEMPRE a última coluna marcada da grade (= o dia selecionado na
   plataforma): quadradinho com qualquer sinal (ponto, X, F, rabisco,
   preenchido) = FALTA; quadradinho em branco = presença. */
function parseChamadaText(text, fileName, selDay) {
  const raw = String(text || '');
  const norm = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const turmaM = raw.match(/turma\s*[:\-]?\s*(\d{1,2}\s*[A-Za-z])\b/i) || String(fileName || '').match(/(\d[A-Za-z])/);
  const turma = turmaM ? turmaM[1].replace(/\s/g, '').toUpperCase() : '';
  const isF = c => /^[FX✗]$/i.test(String(c || '').trim());
  const isMark = c => /^[•·●.FTX✗✓-]$/i.test(String(c || '').trim());
  const BAD = /\b(permanencia|ativa|chamada|tradicional|legenda|presente|falta|transferido|ensino|medio|serie|vespertino|matutino|noturno|fevereiro|janeiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|professor|disciplina|assinatura|total|nome|aluno|aluna|estudante|matricula|situacao|turma|teste|branco|marque|ativo|ativa|cursando|responsavel|endereco|telefone|email|nascimento)\b/;
  const cleanName = str => {
    let t = String(str || '').replace(/[0-9]+/g, ' ').replace(/[•·●✗✓]/g, ' ').replace(/\b[FTX]\b/gi, ' ')
      .replace(/[^A-Za-zÀ-ÿ' ]/g, ' ').replace(/\s+/g, ' ').trim();
    // maior sequência de palavras com cara de nome (2-6 palavras, sem termo de cabeçalho)
    const words = t.split(' ').filter(w => w.length >= 2);
    let best = [], cur = [];
    for (const w of words) {
      if (BAD.test(norm(w))) { if (cur.length > best.length) best = cur; cur = []; continue; }
      cur.push(w);
    }
    if (cur.length > best.length) best = cur;
    return best.slice(0, 6).join(' ');
  };
  let headerDays = null, headerNomeIdx = -1; // TABELA: coluna do aluno + colunas dos dias
  const cands = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = /[;\t|]/.test(line) ? line.split(/[;\t|]/).map(c => c.trim())
      : (/\s{2,}/.test(line.trim()) ? line.trim().split(/\s{2,}/).map(c => c.trim()) : null);
    if (cells) {
      const days = cells.map((c, i) => ({ idx: i, day: /^\d{1,2}$/.test(c) ? +c : null }))
        .filter(d => d.day >= 1 && d.day <= 31);
      if (days.length >= 5 && cells.some(c => /nome|aluno|total/i.test(c))) { headerDays = days;
        headerNomeIdx = cells.findIndex(c => /nome|aluno|estudante/i.test(c)); continue; }
    }
    if (/legenda|perman[êe]ncia ativa|chamada tradicional|professor\(a\)|disciplina\s*:/i.test(line)) continue;
    // nome: célula com mais palavras de nome, ou a linha inteira
    let nome = '';
    if (cells && headerDays && cells.length > headerDays[headerDays.length-1].idx) {
      // linha da tabela: nome fica nas colunas ANTES das colunas dos dias
      nome = cleanName(cells.slice(0, headerDays[0].idx).join(' '));
    }
    if (nome.split(' ').filter(Boolean).length < 2 && cells)
      for (const c of cells) { const n = cleanName(c); if (n.split(' ').length > nome.split(' ').length) nome = n; }
    if (nome.split(' ').filter(Boolean).length < 2) nome = cleanName(line);
    if (nome.split(' ').filter(Boolean).length < 2) continue;
    if (BAD.test(norm(nome))) continue;
    // marcas F/X e ponto, com posição quando há células
    let marksByIdx = null, anyF = false, anyMark = false;
    if (cells && headerDays && cells.length > headerDays[headerDays.length-1].idx) {
      marksByIdx = {};
      headerDays.forEach(d => { const v = (cells[d.idx] || '').trim();
        if (isMark(v)) { marksByIdx[d.day] = v.toUpperCase(); anyMark = true; anyF = true; } });
    } else if (headerDays) {
      // OCR/texto sem alinhamento: marcas no fim da linha, na ordem das colunas;
      // vale a última marca preenchida (última coluna) ou a da data se a grade veio completa
      const toks = line.replace(/[;\t|]/g, ' ').split(/\s+/).filter(isMark);
      if (toks.length) { anyMark = true;
        if (toks.length >= headerDays.length - 2) {
          marksByIdx = {}; headerDays.forEach((d, i) => { if (toks[i]) marksByIdx[d.day] = toks[i].toUpperCase(); });
          anyF = toks.length > 0;
        } else anyF = toks.length > 0; // última marca da linha = última coluna marcada
      }
    } else {
      const toks = line.replace(/[;\t|]/g, ' ').split(/\s+/);
      anyMark = toks.some(isMark); anyF = anyMark; // qualquer sinal depois do nome
    }
    cands.push({ nome, marksByIdx, anyF, anyMark,
      transferido: /\btransferid[oa]\b/i.test(line) });
  }
  const byName = new Map();
  cands.forEach(c => { const k = norm(c.nome); const prev = byName.get(k);
    if (!prev || (c.anyF && !prev.anyF)) byName.set(k, c); });
  const list = [...byName.values()];
  const filledDays = [...new Set(list.flatMap(c => c.marksByIdx ? Object.keys(c.marksByIdx).map(Number) : []))].sort((a, b) => a - b);
  let targetDay = null;
  // última coluna marcada = dia selecionado na plataforma (cabeçalho ignorado)
  if (filledDays.length) targetDay = filledDays[filledDays.length - 1];
  const rows = [];
  for (const c of list) {
    if (c.transferido) continue;
    let falta = false;
    if (c.marksByIdx && targetDay != null && Object.keys(c.marksByIdx).length)
      falta = !!c.marksByIdx[targetDay]; // qualquer sinal na última coluna
    else falta = c.anyF;
    if (!falta) continue;
    rows.push({ turma, nome: c.nome, falta: true,
      obs: targetDay ? `marcação na última coluna preenchida (dia ${String(targetDay).padStart(2, '0')} da grade)` : 'marcação ao lado do nome',
      diaColuna: targetDay });
  }
  rows.sort((a, b) => a.nome.localeCompare(b.nome));
  rows.diaColuna = targetDay;
  rows.totalLidos = list.length;
  return rows;
}
/* Extração de PDF preservando colunas vazias pela posição (x) de cada item:
   o cabeçalho da chamada define as âncoras; quadradinho em branco vira célula
   vazia em vez de deslocar as colunas seguintes. */
async function extractPdfChamadaText(file) {
  try {
    const pdfjs = await import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.2.67/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.2.67/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const out = [];
    for (let pno = 1; pno <= doc.numPages; pno++) {
      const page = await doc.getPage(pno);
      const tc = await page.getTextContent();
      const rowsMap = new Map();
      for (const item of tc.items) {
        if (!item.str.trim()) continue;
        const y = Math.round(item.transform[5] / 3) * 3;
        if (!rowsMap.has(y)) rowsMap.set(y, []);
        rowsMap.get(y).push({ x: item.transform[4], w: item.width || 0, str: item.str.trim() });
      }
      const rowsArr = [...rowsMap.entries()].sort((a, b) => b[0] - a[0]).map(([, cells]) => cells.sort((a, b) => a.x - b.x));
      const headerRow = rowsArr.find(cells =>
        cells.filter(c => /^\d{1,2}$/.test(c.str) && +c.str >= 1 && +c.str <= 31).length >= 5 &&
        cells.some(c => /aluno|nome|total/i.test(c.str)));
      if (!headerRow) { // sem grade de chamada: texto comum da página
        rowsArr.forEach(cells => out.push(cells.map(c => c.str).join('; ')));
        continue;
      }
      const anchors = headerRow.map(c => c.x);
      const bounds = anchors.map((x, i) => i === 0 ? -Infinity : (anchors[i - 1] + x) / 2);
      for (const cells of rowsArr) {
        const cols = anchors.map(() => '');
        for (const c of cells) {
          let idx = 0;
          for (let i = 0; i < anchors.length; i++) if (c.x >= bounds[i]) idx = i;
          cols[idx] = cols[idx] ? cols[idx] + ' ' + c.str : c.str;
        }
        out.push(cols.join('; '));
      }
    }
    return out.join('\n');
  } catch (e) { return ''; }
}

/* ---------- Foto da lista: gabarito = alunos cadastrados da turma ----------
   OCR de foto NÃO cria aluno e NÃO usa turma lida na foto (foi o bug do
   print: nomes lixo "Co EV..." e turma "9F"). Cada linha do OCR é casada,
   em ordem, com um nome real da turma selecionada; linha sem casamento
   convincente é descartada. Falta = qualquer marcação na última coluna
   marcada (token ou tinta no miolo da célula); branco = presença. */
const leiNorm = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
function leiLev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = [...Array(n + 1).keys()];
  for (let i = 1; i <= m; i++) { const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1,
      prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur; }
  return prev[n];
}
const leiTokSim = (a, b) => {
  if (!a || !b) return 0; if (a === b) return 1;
  if (a.length >= 3 && (b.startsWith(a) || a.startsWith(b))) return 0.85;
  return Math.max(0, 1 - leiLev(a, b) / Math.max(a.length, b.length));
};
function leiNameScore(rosterName, lineText) {
  const A = leiNorm(rosterName).split(' ').filter(w => w.length > 1);
  const B = leiNorm(lineText).split(' ').filter(w => w.length > 1);
  if (!A.length || !B.length) return 0;
  const used = new Set(); let sum = 0;
  for (const a of A) { let best = 0, bi = -1;
    B.forEach((b, i) => { if (used.has(i)) return; const s = leiTokSim(a, b);
      if (s > best) { best = s; bi = i; } });
    if (bi >= 0 && best >= 0.55) { used.add(bi); sum += best; } }
  return sum / A.length;
}
function leiGroupLines(words) {
  const ws = (words || []).filter(w => w && w.text && w.bbox)
    .map(w => ({ text: String(w.text).trim(), conf: w.confidence ?? 0,
      x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1,
      cx: (w.bbox.x0 + w.bbox.x1) / 2, cy: (w.bbox.y0 + w.bbox.y1) / 2,
      h: Math.max(1, w.bbox.y1 - w.bbox.y0) }))
    .filter(w => w.text).sort((a, b) => a.cy - b.cy || a.x0 - b.x0);
  const lines = [];
  for (const w of ws) {
    const line = lines.find(l => Math.abs(l.cy - w.cy) <= Math.max(8, 0.55 * Math.max(l.h, w.h)));
    if (line) { line.words.push(w);
      line.cy = line.words.reduce((s, x) => s + x.cy, 0) / line.words.length;
      line.h = Math.max(line.h, w.h); }
    else lines.push({ words: [w], cy: w.cy, h: w.h });
  }
  lines.forEach(l => { l.words.sort((a, b) => a.x0 - b.x0);
    l.text = l.words.map(w => w.text).join(' ');
    l.x0 = Math.min(...l.words.map(w => w.x0)); l.x1 = Math.max(...l.words.map(w => w.x1)); });
  return lines.sort((a, b) => a.cy - b.cy);
}
/* Casa roster (em ordem da chamada) com linhas OCR (em ordem da foto),
   programação dinâmica monotônica: aluno pulado ou linha pulada, nunca
   fora de ordem e nunca nome inventado. */
function leiMatchRoster(words, roster) {
  const lines = leiGroupLines(words);
  const R = roster.length, L = lines.length;
  const lineCall = lines.map(l => { const m = String(l.text || '').match(/^\D{0,3}(\d{1,3})\b/);
    return m ? +m[1] : null; });
  const sc = roster.map((s, i) => lines.map((l, j) => {
    let v = leiNameScore(s.name, l.text);
    // número de chamada no começo da linha ajuda a confirmar a ordem
    const call = s.call_number ?? (i + 1);
    if (lineCall[j] != null && lineCall[j] === call) v = Math.min(1, v + 0.3);
    else if (lineCall[j] != null && Math.abs(lineCall[j] - call) > 2) v *= 0.7;
    return v; }));
  const MIN = 0.45;
  const dp = Array.from({ length: R + 1 }, () => new Float64Array(L + 1));
  const pick = Array.from({ length: R + 1 }, () => new Int8Array(L + 1));
  for (let i = R - 1; i >= 0; i--) for (let j = L - 1; j >= 0; j--) {
    let best = dp[i + 1][j], how = 1;                       // pula aluno
    if (dp[i][j + 1] > best) { best = dp[i][j + 1]; how = 2; } // pula linha
    if (sc[i][j] >= MIN && sc[i][j] + dp[i + 1][j + 1] > best) {
      best = sc[i][j] + dp[i + 1][j + 1]; how = 3; }        // casa
    dp[i][j] = best; pick[i][j] = how;
  }
  const out = []; let i = 0, j = 0;
  while (i < R && j < L) {
    if (pick[i][j] === 3) { out.push({ student: roster[i], rosterIdx: i, line: lines[j], score: sc[i][j] }); i++; j++; }
    else if (pick[i][j] === 2) j++; else i++;
  }
  return { assignments: out, lines };
}
const leiIsFToken = t => /^[fx✗]$/i.test(String(t || '').trim());
const leiIsDotToken = t => /^[•·●.o0°✓-]$/i.test(String(t || '').trim());
/* Tinta da célula: F manuscrito ocupa altura/largura; ponto é um pingo.
   Compara com o fundo local (mediana) para aguentar sombra da foto. */
function leiCellInk(gray, W, H, cx, cy, halfW, halfH) {
  const x0 = Math.max(0, Math.round(cx - halfW)), x1 = Math.min(W - 1, Math.round(cx + halfW));
  const y0 = Math.max(0, Math.round(cy - halfH)), y1 = Math.min(H - 1, Math.round(cy + halfH));
  if (x1 <= x0 || y1 <= y0) return { ratio: 0, height: 0 };
  const vals = [];
  for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) vals.push(gray[y * W + x]);
  vals.sort((a, b) => a - b);
  const bg = vals[Math.floor(vals.length * 0.75)] ?? 255;
  let dark = 0, tot = 0, minY = 1e9, maxY = -1;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    tot++; if (gray[y * W + x] < bg - 45) { dark++; if (y < minY) minY = y; if (y > maxY) maxY = y; } }
  return { ratio: tot ? dark / tot : 0,
    height: maxY >= 0 ? (maxY - minY + 1) / Math.max(1, (y1 - y0 + 1)) : 0 };
}
/* Tinta no miolo da célula: qualquer sinal (ponto, X, F, rabisco,
   preenchido) conta. Linhas retas da grade (coluna/linha cheia de ponta
   a ponta) são removidas antes de contar, para o quadradinho vazio não
   virar falta por causa da borda. */
function leiCellMark(gray, W, H, cx, cy, halfW, halfH) {
  const x0 = Math.max(0, Math.round(cx - halfW)), x1 = Math.min(W - 1, Math.round(cx + halfW));
  const y0 = Math.max(0, Math.round(cy - halfH)), y1 = Math.min(H - 1, Math.round(cy + halfH));
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  if (w < 4 || h < 4) return false;
  const vals = [];
  for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) vals.push(gray[y * W + x]);
  vals.sort((a, b) => a - b);
  const bg = vals[Math.floor(vals.length * 0.8)] ?? 255;
  const dark = [];
  const colCount = new Int32Array(w), rowCount = new Int32Array(h);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++)
    if (gray[y * W + x] < bg - 45) { dark.push([x - x0, y - y0]); colCount[x - x0]++; rowCount[y - y0]++; }
  const kept = dark.filter(([x, y]) => colCount[x] < h * 0.85 && rowCount[y] < w * 0.85);
  return kept.length >= Math.max(6, w * h * 0.012);
}
/* Analisa UMA foto (frente ou verso) contra o gabarito — regra de Lil:
   IGNORA números do cabeçalho (1, 2, 3…), matrícula, situação e total.
   O nome casa com a lista cadastrada (número de chamada ajuda a ordem).
   As colunas são DEDUZIDAS pela posição das marcações à direita dos
   nomes; vale a ÚLTIMA coluna marcada (= dia selecionado na plataforma):
   qualquer sinal nela = falta, branco = presença. */
function leiAnalyzePhoto(ocr, roster) {
  const { assignments, lines } = leiMatchRoster(ocr.words, roster);
  const rowH = assignments.length > 1
    ? (assignments[assignments.length - 1].line.cy - assignments[0].line.cy) /
      Math.max(1, assignments.length - 1) : 30;
  // borda direita da coluna do nome
  const nameEnds = assignments.map(a => {
    const toks = leiNorm(a.student.name).split(' ').filter(w => w.length > 1);
    const ends = a.line.words
      .filter(w => toks.some(t => leiTokSim(t, leiNorm(w.text)) >= 0.55))
      .map(w => w.x1);
    return ends.length ? Math.max(...ends) : a.line.x0;
  }).sort((a, b) => a - b);
  const nameRight = nameEnds.length
    ? nameEnds[Math.min(nameEnds.length - 1, Math.floor(nameEnds.length * 0.9))] : 0;
  const IGNORE = /^(ativo|ativa|transferido|transferida|cursando|total|situacao|matricula|aluno|nome)$/;
  const isMarkTok = w => {
    const t = String(w.text || '').trim();
    if (!t || t.length > 3) return false;
    if (/^\d+$/.test(t)) return false;            // matrícula/cabeçalho/total: números fora
    if (IGNORE.test(leiNorm(t))) return false;    // situação e rótulos fora
    if (t.length === 3 && /^[A-Za-zÀ-ÿ]+$/.test(t)) return false; // palavra, não sinal
    return true;                                   // F, X, •, o, -, ✓, rabisco lido como letra…
  };
  const perLine = assignments.map(a => ({
    a, toks: a.line.words.filter(w => w.cx > nameRight + 6 && isMarkTok(w)) }));
  // deduz as colunas agrupando as marcações pela posição horizontal
  const tol = Math.max(16, (ocr.width || 1600) * 0.014);
  const clusters = [];
  perLine.flatMap(x => x.toks).sort((x, y) => x.cx - y.cx).forEach(w => {
    const c = clusters[clusters.length - 1];
    if (c && w.cx - c.cx <= tol) { c.items.push(w); c.cx = c.items.reduce((s, i) => s + i.cx, 0) / c.items.length; }
    else clusters.push({ cx: w.cx, items: [w] });
  });
  const gaps = clusters.slice(1).map((c, i) => c.cx - clusters[i].cx)
    .filter(g => g > tol * 0.8 && g < tol * 8).sort((a, b) => a - b);
  const colW = gaps.length ? gaps[Math.floor(gaps.length / 2)] : Math.max(36, tol * 2.4);
  /* Linha RETA do aluno (vídeo de Lil 28/12): número de chamada + nome
     identificam o aluno; a linha dele é seguida reta até a última coluna.
     O y de cada linha vem de regressão pela ordem da chamada, então OCR
     que agrupou a linha torta não joga a marcação pro aluno vizinho. */
  let rowY = a => a.line.cy;
  if (assignments.length >= 3) {
    const xs = assignments.map(a => a.rosterIdx ?? 0), ys = assignments.map(a => a.line.cy);
    const mx = xs.reduce((s, v) => s + v, 0) / xs.length;
    const my = ys.reduce((s, v) => s + v, 0) / ys.length;
    const den = xs.reduce((s, v) => s + (v - mx) ** 2, 0);
    if (den > 0) {
      const slope = xs.reduce((s, v, i) => s + (v - mx) * (ys[i] - my), 0) / den;
      if (slope > rowH * 0.4 && slope < rowH * 2.2)
        rowY = a => my + slope * ((a.rosterIdx ?? 0) - mx);
    }
  }
  /* Última coluna marcada por VARREDURA DE TINTA: o X manuscrito muitas
     vezes não vira palavra no OCR, então token sozinho perde a coluna do
     dia. Deduz a sequência de colunas (inclusive extrapolando à direita
     das que o OCR viu) e conta, em cada coluna, quantas linhas têm
     qualquer sinal (token OU tinta no miolo). A última com marcações de
     verdade é o dia; à direita dela é branco, como no vídeo. */
  const candCols = clusters.map(c => ({ cx: c.cx, items: c.items }));
  if (clusters.length >= 2 && ocr.width) {
    let cx = clusters[clusters.length - 1].cx;
    for (let k = 0; k < 8; k++) {
      cx += colW;
      if (cx > ocr.width - colW * 0.4) break;
      if (candCols.some(c => Math.abs(c.cx - cx) <= colW * 0.45)) continue;
      candCols.push({ cx, items: [], extrapolada: true });
    }
  }
  const colMarks = candCols.map(col => perLine.map(({ a, toks }) =>
    toks.some(w => Math.abs(w.cx - col.cx) <= colW * 0.55) ||
    (ocr.gray ? leiCellMark(ocr.gray, ocr.width, ocr.height,
      col.cx, rowY(a), colW * 0.30, rowH * 0.30) : false)));
  let lastIdx = -1;
  for (let i = candCols.length - 1; i >= 0; i--) {
    const n = colMarks[i].filter(Boolean).length;
    if (n >= 2 || (n >= 1 && i === candCols.length - 1 && !candCols[i].extrapolada)) { lastIdx = i; break; }
    if (n >= 1 && candCols.slice(0, i).some((c, j) => colMarks[j].filter(Boolean).length >= 2)) { lastIdx = i; break; }
  }
  const lastCol = lastIdx >= 0
    ? { ...candCols[lastIdx], items: candCols[lastIdx].items.length
        ? candCols[lastIdx].items : colMarks[lastIdx].filter(Boolean) }
    : null;
  const perStudent = new Map();
  perLine.forEach(({ a, toks }, li) => {
    let falta = false;
    if (lastCol) falta = !!colMarks[lastIdx][li];
    else falta = toks.length > 0;
    perStudent.set(a.student.id, { student: a.student, score: a.score,
      marks: falta ? { ultima: 'M' } : {}, anyF: falta, anyMark: toks.length > 0,
      faltaUltima: falta,
      transferido: isTransferredSituation(a.student.situation) });
  });
  return { perStudent, matched: assignments.length, total: roster.length,
    cols: clusters.map(c => c.items.length),
    ultimaColuna: lastCol ? { cx: Math.round(lastCol.cx), marcacoes: lastCol.items.length,
      colunasDeduzidas: clusters.length } : null,
    linesRead: lines.length };
}

let leitorRows = [];
let leitorInfo = '';
function viewLeitor(el) {
  el.innerHTML = `<div class="card"><h3>📷 Leitor inteligente da chamada</h3>
  <p>Selecione a <b>foto da lista</b> — pode ser <b>frente e verso juntos</b> (duas fotos da mesma chamada):
  elas são lidas juntas e geram <b>uma revisão única</b>. Também aceita PDF/arquivo.</p>
  <p>🎯 <b>A turma selecionada abaixo é o gabarito:</b> o leitor associa o <b>número de chamada + nome</b>
  de cada linha com um <b>aluno já cadastrado dessa turma</b> e segue a <b>linha reta dele</b> até a
  última coluna marcada. Nome que o OCR ler errado <b>não vira aluno novo</b>
  e a turma escrita na foto é ignorada — vale a selecionada. Confira a turma antes de ler.</p>
  <p>✏️ <b>Qualquer marcação na última coluna marcada = falta.</b> Ponto, X, F, rabisco,
  quadradinho preenchido — qualquer sinal conta. <b>Quadradinho em branco = presença.</b>
  Marque só quem faltou, do jeito que quiser.</p>
  <p class="muted">📅 A <b>última coluna marcada</b> da ficha é o <b>dia selecionado acima</b> —
  os números do cabeçalho, matrícula, situação e total são ignorados. Frente e verso:
  selecione <b>frente primeiro, verso depois</b>.</p>
  <p class="muted">⚠️ Leitura de foto (OCR) pode errar — por isso <b>nada é gravado antes da sua revisão editável</b>.
  Foto nítida, reta e com boa luz lê muito melhor. Sem internet o OCR não carrega: aí adicione as linhas manualmente.</p>
  <div class="row"><label style="flex:1">Data da chamada <input type="date" id="leiDate" value="${ui.date}"></label>
  <label style="flex:1">Turma da chamada (gabarito) <select id="leiClass">${xClassOpts(ui.classId)}</select></label></div>
  <p><input type="file" id="leiFiles" multiple accept="image/*,.pdf,.txt,.csv"></p>
  <p class="muted">🖼️ Foto torta ou deitada? Ao selecionar, toque em <b>✏️ Editar foto</b> para
  <b>cortar, girar e endireitar</b> antes de ler — ficha em <b>paisagem</b> (deitada) lê melhor.</p>
  <div id="leiPhotos"></div><div id="leiEditor"></div>
  <p><button id="leiRead">🔎 Ler anexos selecionados</button>
  <button id="leiManual" class="secondary">✍️ Adicionar linha manual</button></p>
  <div id="leiOut"></div></div>`;
  const out = el.querySelector('#leiOut');
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  function matchRow(r) {
    // Foto: turma e aluno vêm do gabarito (turma selecionada), nunca do OCR.
    if (r.origem === 'foto' || r.studentId) {
      const cls = classById(+el.querySelector('#leiClass').value);
      const stu = r.studentId ? studentById(r.studentId) : null;
      return { ...r, classId: cls?.id || null, turma: cls ? classLabel(cls) : (r.turma || ''),
        nome: stu?.name || r.nome || '', studentId: stu?.id || null,
        status: r.falta ? 'falta' : 'ignorar', novo: false, nomeDiferente: false,
        atualizarNome: false };
    }
    const cls = state.classes.find(c => norm(c.name) === norm(r.turma)) || classById(+el.querySelector('#leiClass').value);
    const toks = x => norm(x).split(' ').filter(w => w.length > 1);
    const score = (a, b) => { const A = toks(a), B = toks(b); if (!A.length || !B.length) return 0;
      const hit = A.filter(w => B.some(v => v === w || v.startsWith(w) || w.startsWith(v))).length;
      return (2 * hit) / (A.length + B.length); };
    let stu = r.nome ? state.students.find(x => norm(x.name) === norm(r.nome)) : null;
    let similar = null;
    if (!stu && r.nome) {
      const ranked = state.students.map(x => ({ x, sc: score(r.nome, x.name) }))
        .sort((a, b) => b.sc - a.sc);
      if (ranked[0] && ranked[0].sc >= 0.6) similar = ranked[0].x;
    }
    const found = stu || similar;
    return { ...r, classId: cls?.id || null, studentId: found?.id || null,
      status: r.falta ? 'falta' : 'ignorar',
      novo: !found, nomeDiferente: !!similar, atualizarNome: false };
  }
  function renderRows() {
    if (!leitorRows.length) { out.innerHTML = ''; return; }
    const cnt = s => leitorRows.filter(r => r.status === s).length;
    out.innerHTML = `<h4>Revisão — só faltas, qualquer marcação (${cnt('falta')}) — confira antes de confirmar</h4>
    ${leitorInfo ? `<p class="muted">${esc(leitorInfo)}</p>` : ''}
    <div style="overflow:auto"><table><tr><th>Turma</th><th>Nome lido (coluna do aluno)</th>
    <th>Situação</th><th>Cruzamento pelo nome</th></tr>
    ${leitorRows.map((r, i) => `<tr>
      <td>${r.origem === 'foto' ? esc(r.turma || '')
        : `<input data-lr="${i}:turma" value="${esc(r.turma || '')}" size="6">`}</td>
      <td>${r.origem === 'foto' ? `<b>${esc(r.nome || '')}</b>`
        : `<input data-lr="${i}:nome" value="${esc(r.nome || '')}">`}</td>
      <td><select data-lr="${i}:status">${['falta','ignorar'].map(x =>
        `<option ${r.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
      <td>${r.origem === 'foto'
        ? (r.studentId ? '✅ ' + esc(studentById(r.studentId)?.name || '') +
            (r.confianca != null && r.confianca < 0.75 ? ' ⚠️ confira este nome na foto' : '')
          : '⚠️ sem aluno do gabarito — será ignorado')
        : r.novo ? '🆕 aluno novo (cadastra)' : r.nomeDiferente
        ? `⚠️ nome diferente do cadastro (${esc(studentById(r.studentId)?.name || '')})
           <label class="checkline"><input type="checkbox" data-lr-up="${i}"> atualizar nome</label>`
        : '✅ ' + esc(studentById(r.studentId)?.name || '')}</td></tr>`).join('')}
    </table></div>
    <p><button id="leiConfirm">✅ Confirmar e marcar faltas</button></p>`;
    out.querySelectorAll('[data-lr]').forEach(inp => inp.onchange = () => {
      const [i, f] = inp.dataset.lr.split(':'); leitorRows[+i][f] = inp.value.trim();
      if (f !== 'status') leitorRows[+i] = matchRow({ ...leitorRows[+i], falta: leitorRows[+i].status === 'falta' });
      renderRows();
    });
    out.querySelectorAll('[data-lr-up]').forEach(cb => cb.onchange = () => leitorRows[+cb.dataset.lrUp].atualizarNome = cb.checked);
    out.querySelector('#leiConfirm').onclick = async () => {
      const date = el.querySelector('#leiDate').value || ui.date;
      let faltas = 0, novos = 0;
      try {
        for (const r of leitorRows) {
          if (r.status !== 'falta') continue;
          if (!r.nome && !r.studentId) continue;
          let sid = r.studentId;
          if (!sid && r.origem === 'foto') continue; // foto nunca cadastra nome do OCR
          if (!sid) {
            const enr = ('LEITURA-' + Date.now() + '-' + Math.floor(Math.random() * 9999));
            const [stu] = await upsert('students', [{ name: r.nome, enrollment: String(enr),
              guardian_name: r.guardian_name||'', guardian_cpf: (typeof cpfValido==='function'&&cpfValido(r.guardian_cpf))?digits(r.guardian_cpf):'',
              guardian_phone: r.guardian_phone||'', guardian_email: r.guardian_email||'',
              cpf: (typeof cpfValido==='function'&&cpfValido(r.cpf))?digits(r.cpf):'', address: r.address||'',
              birth_date: (typeof impDate==='function'?impDate(r.birth_date):null)||null }], 'enrollment');
            sid = stu.id; novos++;
            if (r.classId) await upsert('enrollments', [{ student_id: sid, class_id: r.classId, year: ui.year,
              call_number: null, situation: 'cursando' }],
              'student_id,year');
          } else if (r.atualizarNome && r.nome) {
            await patch('students', '?id=eq.' + sid, { name: r.nome });
          }
          if (r.classId) {
            await upsert('attendance', [{ student_id: sid, class_id: r.classId, date,
              status: 'falta', recorded_by: xMe() + ' (leitor)' }], 'student_id,class_id,date');
            faltas++;
          }
        }
        leitorRows = []; await loadData(); renderSchool();
        toast(`Leitura confirmada: ${faltas} falta(s) marcada(s)${novos ? ', ' + novos + ' aluno(s) novo(s)' : ''}. Veja em Alunos com falta hoje. 📷`);
      } catch (e) { toast(dbErrorPT(e)); }
    };
  }
  function parseText(text, fileName) {
    const dateVal = el.querySelector('#leiDate')?.value || ui.date;
    const rows = parseChamadaText(text, fileName, +String(dateVal).slice(8, 10));
    leitorInfo = rows.totalLidos
      ? `Tabela reconhecida: li ${rows.totalLidos} nome(s) na coluna do aluno` +
        (rows.diaColuna ? ` · última coluna preenchida: dia ${String(rows.diaColuna).padStart(2, '0')} da grade` : '') +
        ` · ${rows.length} com marcação (falta). Branco = presença.`
      : '';
    return rows;
  }
  async function leiLoadTesseract() {
    if (!window.Tesseract) await new Promise((res, rej) => {
      const sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      sc.onload = res; sc.onerror = rej; document.head.appendChild(sc);
    });
  }
  /* Prepara a foto SEM limiar duro (o corte 90/170 destruía letra e sombra
     virava borrão — origem dos nomes lixo). Cinza + contraste esticado;
     modo 'crop' recorta automaticamente a região da tabela. */
  async function leiPrepare(file, mode) {
    const bmp = await createImageBitmap(file);
    let sx = 0, sy = 0, sw = bmp.width, sh = bmp.height;
    if (mode === 'crop') {
      try {
        const probe = document.createElement('canvas');
        const ps = Math.min(1, 800 / bmp.width);
        probe.width = Math.round(bmp.width * ps); probe.height = Math.round(bmp.height * ps);
        const pctx = probe.getContext('2d'); pctx.drawImage(bmp, 0, 0, probe.width, probe.height);
        const d = pctx.getImageData(0, 0, probe.width, probe.height).data;
        const rowDark = new Float64Array(probe.height), colDark = new Float64Array(probe.width);
        for (let y = 0; y < probe.height; y++) for (let x = 0; x < probe.width; x++) {
          const i = (y * probe.width + x) * 4;
          const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          if (g < 150) { rowDark[y]++; colDark[x]++; }
        }
        const bounds = (arr, total, frac) => {
          let a = -1, b = -1;
          arr.forEach((v, i) => { if (v / total > frac) { if (a < 0) a = i; b = i; } });
          return [a, b];
        };
        const [ry0, ry1] = bounds(rowDark, probe.width, 0.06);
        const [cx0, cx1] = bounds(colDark, probe.height, 0.04);
        if (ry0 >= 0 && cx0 >= 0) {
          const padX = probe.width * 0.02, padY = probe.height * 0.02;
          sx = Math.max(0, (cx0 - padX) / ps); sy = Math.max(0, (ry0 - padY) / ps);
          sw = Math.min(bmp.width - sx, (cx1 - cx0 + 2 * padX) / ps);
          sh = Math.min(bmp.height - sy, (ry1 - ry0 + 2 * padY) / ps);
          if (sw < bmp.width * 0.45 || sh < bmp.height * 0.35) { sx = sy = 0; sw = bmp.width; sh = bmp.height; }
        }
      } catch {}
    }
    const scale = Math.min(2, Math.max(1, 2400 / sw));
    const cv = document.createElement('canvas');
    cv.width = Math.round(sw * scale); cv.height = Math.round(sh * scale);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
    const img = ctx.getImageData(0, 0, cv.width, cv.height), d = img.data;
    const hist = new Uint32Array(256);
    const gray = new Uint8ClampedArray(cv.width * cv.height);
    for (let i = 0, k = 0; i < d.length; i += 4, k++) {
      gray[k] = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      hist[gray[k]]++;
    }
    const total = gray.length;
    let lo = 0, hi = 255, acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * 0.02) { lo = v; break; } }
    acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= total * 0.02) { hi = v; break; } }
    if (hi - lo < 60) { lo = Math.max(0, lo - 30); hi = Math.min(255, hi + 30); }
    for (let i = 0, k = 0; i < d.length; i += 4, k++) {
      let v = Math.round((gray[k] - lo) * 255 / Math.max(1, hi - lo));
      v = Math.max(0, Math.min(255, v));
      if (mode === 'soft') v = v > 195 ? 255 : v < 105 ? 0 : Math.round(128 + (v - 150) * 1.6);
      gray[k] = v; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    return { blob, gray, width: cv.width, height: cv.height };
  }
  async function leiOcrOnce(prep) {
    const { data } = await window.Tesseract.recognize(prep.blob, 'por', {
      tessedit_pageseg_mode: '6', preserve_interword_spaces: '1',
      user_defined_dpi: '300' });
    return { text: data.text || '', words: data.words || [],
      gray: prep.gray, width: prep.width, height: prep.height };
  }
  /* Lê UMA foto contra o gabarito; se casar poucos alunos, tenta outro
     preparo e fica com o melhor casamento. */
  async function ocrPhotoRoster(file, roster) {
    await leiLoadTesseract();
    let best = null;
    for (const mode of ['crop', 'full', 'soft']) {
      try {
        const prep = await leiPrepare(file, mode === 'full' ? 'full' : mode);
        const ocr = await leiOcrOnce(prep);
        const res = leiAnalyzePhoto(ocr, roster);
        if (!best || res.matched > best.matched) best = res;
        if (best.matched >= Math.max(3, roster.length * 0.6)) break;
      } catch {}
    }
    return best || { perStudent: new Map(), matched: 0, total: roster.length, cols: [] };
  }

  /* ---------- Editor de foto: cortar, girar, endireitar ---------- */
  const leiPhotos = []; // {key, file, url, editedBlob, editedUrl}
  const photoKey = f => f.name + '|' + f.size + '|' + f.lastModified;
  function renderPhotoList() {
    const box = el.querySelector('#leiPhotos');
    if (!leiPhotos.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:10px;margin:8px 0">
      ${leiPhotos.map((ph, i) => `<div style="text-align:center;max-width:150px">
        <img src="${ph.editedUrl || ph.url}" alt="" style="max-width:150px;max-height:110px;border-radius:8px;border:1px solid #ccc">
        <div class="muted" style="font-size:12px;word-break:break-all">${esc(ph.file.name)}${ph.editedBlob ? ' ✓ editada' : ''}</div>
        <button class="secondary" data-lei-edit="${i}">✏️ Editar foto</button></div>`).join('')}
      </div>`;
    box.querySelectorAll('[data-lei-edit]').forEach(b => b.onclick = () => openPhotoEditor(+b.dataset.leiEdit));
  }
  el.querySelector('#leiFiles').onchange = e => {
    leiPhotos.length = 0;
    [...e.target.files].filter(f => f.type.startsWith('image/')).forEach(f =>
      leiPhotos.push({ key: photoKey(f), file: f, url: URL.createObjectURL(f), editedBlob: null, editedUrl: null }));
    el.querySelector('#leiEditor').innerHTML = '';
    renderPhotoList();
  };
  async function openPhotoEditor(idx) {
    const ph = leiPhotos[idx]; if (!ph) return;
    const box = el.querySelector('#leiEditor');
    let bmp;
    try { bmp = await createImageBitmap(ph.file); }
    catch { return toast('Não consegui abrir essa foto para editar.'); }
    const st = { rot90: 0, angle: 0, crop: null }; // crop em frações do espaço já girado
    box.innerHTML = `<div class="card" style="border:2px solid #0f766e">
      <h4>✏️ Editar foto — ${esc(ph.file.name)}</h4>
      <p class="muted">Arraste sobre a foto para <b>cortar</b> só a tabela. Use os botões para
      <b>girar</b> e a barrinha para <b>endireitar</b> foto torta.</p>
      <div id="leiEdWrap" style="position:relative;display:inline-block;max-width:100%;touch-action:none;user-select:none">
        <canvas id="leiEdCanvas" style="max-width:100%;height:auto;display:block;border-radius:8px;background:#eee"></canvas>
        <div id="leiEdCrop" style="position:absolute;border:2px dashed #0f766e;background:rgba(15,118,110,.15);display:none;pointer-events:none"></div>
      </div>
      <p>
        <button class="secondary" id="leiRotL">⟲ Girar 90°</button>
        <button class="secondary" id="leiRotR">⟳ Girar 90°</button>
        <button class="secondary" id="leiLandscape">🖼️ Deixar em paisagem</button>
        <button class="secondary" id="leiCropClear">Limpar corte</button>
      </p>
      <label style="display:block">Endireitar (desentortar): <b id="leiAngleVal">0°</b>
        <input type="range" id="leiAngle" min="-20" max="20" step="0.5" value="0" style="width:100%"></label>
      <p><button id="leiEdApply">✅ Usar foto editada</button>
      <button class="secondary" id="leiEdReset">↩️ Restaurar original</button>
      <button class="secondary" id="leiEdCancel">Cancelar</button></p>
      <p class="muted" id="leiEdInfo"></p></div>`;
    const cv = box.querySelector('#leiEdCanvas'), wrap = box.querySelector('#leiEdWrap'),
      cropEl = box.querySelector('#leiEdCrop'), info = box.querySelector('#leiEdInfo');
    function rotatedSize() {
      const rad = (st.rot90 * 90 + st.angle) * Math.PI / 180;
      const c = Math.abs(Math.cos(rad)), sn = Math.abs(Math.sin(rad));
      return { w: Math.round(bmp.width * c + bmp.height * sn),
               h: Math.round(bmp.width * sn + bmp.height * c), rad };
    }
    function draw(canvas, maxW) {
      const { w, h, rad } = rotatedSize();
      const scale = maxW ? Math.min(1, maxW / w) : 1;
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(rad); ctx.scale(scale, scale);
      ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
      return { w, h };
    }
    function showCrop() {
      if (!st.crop) { cropEl.style.display = 'none'; info.textContent = 'Sem corte — a foto inteira será lida.'; return; }
      const r = cv.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      cropEl.style.display = 'block';
      cropEl.style.left = (r.left - wr.left + st.crop.x * r.width) + 'px';
      cropEl.style.top = (r.top - wr.top + st.crop.y * r.height) + 'px';
      cropEl.style.width = (st.crop.w * r.width) + 'px';
      cropEl.style.height = (st.crop.h * r.height) + 'px';
      info.textContent = 'Corte marcado — só essa parte será lida. Arraste de novo para remarcar.';
    }
    function refresh() { draw(cv, 900); requestAnimationFrame(showCrop); }
    // arrastar para cortar
    let drag = null;
    const frac = e => { const r = cv.getBoundingClientRect();
      return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
               y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
    wrap.addEventListener('pointerdown', e => { drag = frac(e); wrap.setPointerCapture(e.pointerId); });
    wrap.addEventListener('pointermove', e => { if (!drag) return; const f = frac(e);
      st.crop = { x: Math.min(drag.x, f.x), y: Math.min(drag.y, f.y),
                  w: Math.abs(f.x - drag.x), h: Math.abs(f.y - drag.y) }; showCrop(); });
    wrap.addEventListener('pointerup', () => { drag = null;
      if (st.crop && (st.crop.w < 0.05 || st.crop.h < 0.05)) st.crop = null; showCrop(); });
    box.querySelector('#leiRotL').onclick = () => { st.rot90 = (st.rot90 + 3) % 4; st.crop = null; refresh(); };
    box.querySelector('#leiRotR').onclick = () => { st.rot90 = (st.rot90 + 1) % 4; st.crop = null; refresh(); };
    box.querySelector('#leiLandscape').onclick = () => {
      const { w, h } = rotatedSize(); if (h > w) st.rot90 = (st.rot90 + 1) % 4;
      st.crop = null; refresh(); toast('Foto em paisagem 🖼️ Confira se não ficou de cabeça para baixo — se ficou, gire 90° duas vezes.'); };
    box.querySelector('#leiCropClear').onclick = () => { st.crop = null; showCrop(); };
    box.querySelector('#leiAngle').oninput = e => { st.angle = +e.target.value;
      box.querySelector('#leiAngleVal').textContent = st.angle + '°'; refresh(); };
    box.querySelector('#leiEdCancel').onclick = () => { box.innerHTML = ''; };
    box.querySelector('#leiEdReset').onclick = () => {
      ph.editedBlob = null; if (ph.editedUrl) URL.revokeObjectURL(ph.editedUrl); ph.editedUrl = null;
      box.innerHTML = ''; renderPhotoList(); toast('Foto restaurada para a original.'); };
    box.querySelector('#leiEdApply').onclick = async () => {
      const full = document.createElement('canvas');
      const { w, h } = draw(full, 2600);
      let outCv = full;
      if (st.crop) {
        outCv = document.createElement('canvas');
        outCv.width = Math.max(1, Math.round(st.crop.w * full.width));
        outCv.height = Math.max(1, Math.round(st.crop.h * full.height));
        outCv.getContext('2d').drawImage(full,
          st.crop.x * full.width, st.crop.y * full.height, outCv.width, outCv.height,
          0, 0, outCv.width, outCv.height);
      }
      ph.editedBlob = await new Promise(r => outCv.toBlob(r, 'image/png'));
      if (ph.editedUrl) URL.revokeObjectURL(ph.editedUrl);
      ph.editedUrl = URL.createObjectURL(ph.editedBlob);
      box.innerHTML = ''; renderPhotoList();
      toast('Foto editada pronta ✓ Agora toque em 🔎 Ler anexos selecionados.');
    };
    refresh();
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  el.querySelector('#leiManual').onclick = () => {
    leitorRows.push(matchRow({ turma: classById(+el.querySelector('#leiClass').value)?.name || '',
      nome: '', falta: true })); renderRows();
  };
  el.querySelector('#leiRead').onclick = async () => {
    const files = [...el.querySelector('#leiFiles').files];
    if (!files.length) return toast('Selecione as fotos/anexos da ficha primeiro.');
    const cls = classById(+el.querySelector('#leiClass').value);
    const roster = cls ? classStudents(cls.id) : [];
    const photos = files.filter(f => f.type.startsWith('image/'));
    if (photos.length && !roster.length)
      return toast('A turma selecionada não tem alunos cadastrados para usar como gabarito. Importe o cadastro da turma ou selecione outra turma.');
    out.innerHTML = '<p>🔎 Lendo ' + files.length + ' anexo(s)' +
      (photos.length > 1 ? ' — frente e verso juntos, revisão única' : '') + '…</p>';
    let rows = [], infos = [];
    // Fotos (frente/verso): mesma chamada, gabarito único, revisão única.
    if (photos.length) {
      const merged = new Map(); let matchedMax = 0;
      for (const f of photos) {
        try {
          const ph = leiPhotos.find(x => x.key === photoKey(f));
          const res = await ocrPhotoRoster(ph?.editedBlob || f, roster);
          matchedMax = Math.max(matchedMax, res.matched);
          infos.push(`${f.name}: casei ${res.matched} de ${res.total} alunos do gabarito` +
            (res.ultimaColuna ? ` · ${res.ultimaColuna.colunasDeduzidas} coluna(s) deduzida(s), última com ${res.ultimaColuna.marcacoes} marcação(ões)` : ' · nenhuma coluna de marcação detectada'));
          for (const [sid, info] of res.perStudent) {
            const prev = merged.get(sid);
            if (!prev) merged.set(sid, { ...info, marks: { ...info.marks } });
            else {
              // verso depois da frente: a última foto manda nos alunos
              // casados nela (colunas seguintes); quem só está numa, fica.
              prev.faltaUltima = info.faltaUltima;
              prev.anyF = info.anyF;
              prev.anyMark = prev.anyMark || info.anyMark;
              prev.score = Math.max(prev.score, info.score);
            }
          }
        } catch { toast('Não consegui ler ' + f.name + ' — confira na revisão ou adicione manual.'); }
      }
      infos.push('última coluna marcada = dia selecionado acima; qualquer sinal nela é falta, branco é presença');
      if (matchedMax < Math.max(3, roster.length * 0.4))
        infos.push('⚠️ casei poucos nomes — confira se a turma selecionada é a da foto e se o cadastro dessa turma já foi importado; tente foto mais reta/nítida ou cortar só a tabela em ✏️ Editar foto. Nenhum aluno novo foi criado.');
      for (const info of merged.values()) {
        if (info.transferido) continue;
        if (!info.faltaUltima) continue;
        rows.push({ origem: 'foto', studentId: info.student.id,
          nome: info.student.name, turma: cls ? classLabel(cls) : '',
          falta: true, confianca: info.score,
          obs: 'marcação na última coluna marcada' });
      }
      rows.sort((a, b) => (roster.findIndex(s => s.id === a.studentId) -
        roster.findIndex(s => s.id === b.studentId)));
    }
    for (const f of files.filter(x => !x.type.startsWith('image/'))) {
      try {
        if (/pdf$/i.test(f.name) && typeof extractPdfText === 'function') {
          const txt = (await extractPdfChamadaText(f)) || (typeof extractPdfText === 'function' ? await extractPdfText(f) : '');
          if (!txt.trim()) toast(f.name + ': PDF sem texto (escaneado). Envie como foto para o OCR ou use o PDF original da escola.');
          else rows = rows.concat(parseText(txt, f.name));
        } else rows = rows.concat(parseText(await f.text(), f.name));
      } catch { toast('Não consegui ler ' + f.name + ' — confira na revisão ou adicione manual.'); }
    }
    if (infos.length) leitorInfo = infos.join(' · ') +
      ` · ${rows.filter(r => r.origem === 'foto').length} falta(s) na revisão. Branco = presença.`;
    // Revisão única: sem duplicar aluno (frente+verso/PDF da mesma chamada)
    const seen = new Set();
    leitorRows = rows.map(matchRow).filter(r => {
      const k = r.studentId ? 'id:' + r.studentId : 'nome:' + norm(r.nome);
      if (seen.has(k)) return false; seen.add(k); return true;
    });
    if (!leitorRows.length) out.innerHTML = `<p class="imp-alert">${esc(leitorInfo || 'Não identifiquei a ficha.')}
      <b>Nenhuma marcação na última coluna</b> — branco é presença. Confira a <b>turma do gabarito</b> e a data marcada acima,
      tente foto mais nítida/reta, cortar só a tabela ou <b>Adicionar linha manual</b>. Nenhum aluno novo foi criado a partir da foto.</p>`;
    else renderRows();
  };
  renderRows();
}

/* ---------- 2) Mediação Professores ---------- */
function viewMediacaoProf(el) {
  const list = xList('teacherMediations'); if (!list) return xNeed(el);
  const from = ui.medFrom || ui.date.slice(0, 8) + '01', to = ui.medTo || ui.date;
  const inP = list.filter(m => m.date >= from && m.date <= to);
  const rank = {}; inP.forEach(m => rank[m.teacher_name] = (rank[m.teacher_name] || 0) + 1);
  el.innerHTML = `<div class="card"><h3>🤝 Mediação Professores</h3>
  <p class="muted">Registro de ocorrências de professores (sem WhatsApp — é interno da coordenação/gestão).</p>
  <div class="row"><label>Professor(a) <input id="mpName" list="mpNames" placeholder="nome">
    <datalist id="mpNames">${xTeacherNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
  <label>Turma <select id="mpClass"><option value="">—</option>${xClassOpts(ui.classId)}</select></label>
  <label>Data <input type="date" id="mpDate" value="${ui.date}"></label></div>
  <label>Tópicos <input id="mpTopics" placeholder="ex.: atraso, corredor, celular, combinado"></label>
  <label>Detalhe <textarea id="mpDetail" rows="2"></textarea></label>
  <p><button id="mpAdd">Registrar ocorrência</button></p>
  <h4>Quantitativo / ranking no período</h4>
  <div class="row"><label>De <input type="date" id="mpFrom" value="${from}"></label>
  <label>Até <input type="date" id="mpTo" value="${to}"></label>
  <button id="mpFilter" class="secondary">Filtrar período</button></div>
  <table><tr><th>Professor(a)</th><th>Ocorrências</th></tr>
  ${Object.entries(rank).sort((a, b) => b[1] - a[1]).map(([n, c]) =>
    `<tr><td>${esc(n)}</td><td><b>${c}</b></td></tr>`).join('') || '<tr><td colspan="2">Nenhuma no período.</td></tr>'}</table>
  <h4>Registros (${inP.length})</h4>
  ${inP.map(m => `<p>• <b>${esc(m.teacher_name)}</b> ${m.class_id ? '(' + esc(classLabel(classById(m.class_id))) + ')' : ''}
    — ${fmtDate(m.date)} · ${esc(m.topics || '')}<br><span class="muted">${esc(m.detail || '')}</span>
    <button class="secondary" data-mp-swap="${m.id}">Trocar professor</button>
    <button class="secondary" data-mp-del="${m.id}">Excluir</button></p>`).join('') || '<p class="muted">Nenhum registro.</p>'}
  </div>`;
  el.querySelector('#mpFilter').onclick = () => { ui.medFrom = el.querySelector('#mpFrom').value;
    ui.medTo = el.querySelector('#mpTo').value; renderSchool(); };
  el.querySelector('#mpAdd').onclick = async () => {
    const name = el.querySelector('#mpName').value.trim();
    if (!name) return toast('Informe o professor (pode adicionar nome novo).');
    try { await xSave('teacher_mediations', { teacher_name: name,
      teacher_profile_id: xTeachers().find(p => (p.name || p.email) === name)?.id || null,
      class_id: el.querySelector('#mpClass').value ? +el.querySelector('#mpClass').value : null,
      date: el.querySelector('#mpDate').value || ui.date,
      topics: el.querySelector('#mpTopics').value, detail: el.querySelector('#mpDetail').value }); renderSchool(); toast('Ocorrência registrada. 🤝');
    } catch (e) { toast(dbErrorPT(e)); }
  };
  el.querySelectorAll('[data-mp-del]').forEach(b => b.onclick = async () => {
    if (!confirm('Excluir este registro?')) return;
    await del('teacher_mediations', '?id=eq.' + b.dataset.mpDel); await loadData(); renderSchool(); });
  el.querySelectorAll('[data-mp-swap]').forEach(b => b.onclick = async () => {
    const name = prompt('Trocar para qual professor?'); if (!name) return;
    await patch('teacher_mediations', '?id=eq.' + b.dataset.mpSwap, { teacher_name: name.trim() });
    await loadData(); renderSchool(); });
}

/* ---------- 3) Posso ajudar + documentos ---------- */
async function paOpenDoc(kind, page) {
  const docs = xList('schoolDocuments') || [];
  const doc = docs.find(d => d.kind === kind);
  if (!doc) return toast('Documento ainda não anexado. Anexe em Posso ajudar → Documentos da escola.');
  try {
    const cacheKey = 'pa_doc_' + doc.id + '_' + (doc.version || '');
    let url = sessionStorage.getItem(cacheKey);
    if (!url) {
      const r = await api('/storage/v1/object/sign/documentos-escola/' + doc.storage_path,
        { method: 'POST', body: { expiresIn: 3600 } });
      url = CFG.url + '/storage/v1' + (r.signedURL || r.signedUrl);
      sessionStorage.setItem(cacheKey, url);
    }
    window.open(url + (page ? '#page=' + page : ''), '_blank');
  } catch (e) { toast(dbErrorPT(e)); }
}
function viewPossoAjudar(el) {
  const docs = xList('schoolDocuments');
  el.innerHTML = `<div class="card"><h3>💡 Posso ajudar</h3>
  <h4>📚 Documentos da escola</h4>
  <p class="muted">Anexe uma vez; depois abre dentro do aparelho sem baixar toda vez (cache da sessão + link assinado).
  Só equipe da escola vê — responsável e rede não.</p>
  ${['ppp:PPP 2026','regimento:Regimento Escolar 2026'].map(x => { const [k, label] = x.split(':');
    const d = (docs || []).find(y => y.kind === k);
    return `<p><button data-doc="${k}">📖 Abrir ${label}</button>
      <span class="muted">${d ? 'anexado: ' + esc(d.title) : 'ainda não anexado'}</span>
      ${isAdmRole() ? `<input type="file" accept="application/pdf" data-doc-up="${k}">` : ''}</p>`; }).join('')}
  <h4>Situações do dia a dia</h4>
  ${(window.PA_AJUDA || []).map((s, i) => `<details class="card" style="margin:.4rem 0">
    <summary><b>${esc(s.icone || '•')} ${esc(s.titulo)}</b></summary>
    <p>${esc(s.resumo)}</p><p><b>No app:</b> ${esc(s.app || '')}</p>
    <p class="muted"><b>Fonte completa:</b> ${esc(s.fonte)}</p>
    ${s.doc ? `<button class="secondary" data-doc-page="${s.doc}:${s.pagina || ''}">📖 Abrir na fonte${s.pagina ? ' (p. ' + s.pagina + ')' : ''}</button>` : ''}
    </details>`).join('') || '<p>Conteúdo carregando…</p>'}
  </div>`;
  el.querySelectorAll('[data-doc]').forEach(b => b.onclick = () => paOpenDoc(b.dataset.doc));
  el.querySelectorAll('[data-doc-page]').forEach(b => b.onclick = () => {
    const [k, p] = b.dataset.docPage.split(':'); paOpenDoc(k, p); });
  el.querySelectorAll('[data-doc-up]').forEach(inp => inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    const kind = inp.dataset.docUp, path = kind + '-' + Date.now() + '.pdf';
    try {
      const res = await fetch(CFG.url + '/storage/v1/object/documentos-escola/' + path, {
        method: 'POST', headers: { apikey: CFG.anon, Authorization: 'Bearer ' + schoolSession.access_token,
          'Content-Type': 'application/pdf' }, body: f });
      if (!res.ok) throw new Error('Upload recusado (' + res.status + '). Rode o SQL 28/12.');
      await xSave('school_documents', { title: f.name, kind, storage_path: path,
        version: String(Date.now()) });
      renderSchool(); toast('Documento anexado. Agora abre sem baixar toda vez. 📚');
    } catch (e) { toast(dbErrorPT(e)); }
  });
}

/* ---------- 9) LGPD ---------- */
function viewLGPD(el) {
  el.innerHTML = `<div class="card"><h3>🔐 LGPD — o que pode e o que não pode</h3>
  <p class="muted">Guia rápido da equipe (Lei 13.709/2018). Na dúvida, pergunte à coordenação/gestão antes de compartilhar.</p>
  ${(window.PA_LGPD || []).map(t => `<details class="card" style="margin:.4rem 0">
    <summary><b>${esc(t.titulo)}</b></summary>
    <p><b>✅ Pode:</b></p><ul>${(t.pode || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <p><b>🚫 Não pode:</b></p><ul>${(t.nao || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <p class="muted"><b>Fonte:</b> ${esc(t.fonte || 'LGPD — Lei 13.709/2018')}</p></details>`).join('')}
  </div>`;
}

/* ---------- 10) Reunião de Liderança ---------- */
function viewLideranca(el) {
  const list = xList('leadershipMeetings'); if (!list) return xNeed(el);
  el.innerHTML = `<div class="card"><h3>🎓 Reunião de Liderança</h3>
  <p class="muted">Líderes de sala: marque os dias, registre reclamações e elogios das turmas.</p>
  <div class="row"><label>Data <input type="date" id="liDate" value="${ui.date}"></label>
  <label>Turma <select id="liClass">${xClassOpts(ui.classId)}</select></label>
  <label>Líder <input id="liLeader" placeholder="nome do líder"></label>
  <label>Tipo <select id="liKind"><option value="reclamacao">📣 Reclamação</option>
    <option value="elogio">🌟 Elogio</option><option value="topico">📝 Tópico da reunião</option></select></label></div>
  <label>Registro <textarea id="liDetail" rows="2"></textarea></label>
  <p><button id="liAdd">Registrar</button></p>
  <h4>Registros (${list.length})</h4>
  ${list.map(m => `<p>${m.kind === 'elogio' ? '🌟' : m.kind === 'reclamacao' ? '📣' : '📝'}
    <b>${esc(classLabel(classById(m.class_id)))}</b> — ${fmtDate(m.date)} · líder ${esc(m.leader_name || '—')}
    · <i>${esc(m.status || 'aberto')}</i><br>${esc(m.detail || '')}
    <button class="secondary" data-li-done="${m.id}">Marcar atendido</button></p>`).join('') || '<p class="muted">Nenhum registro.</p>'}
  </div>`;
  el.querySelector('#liAdd').onclick = async () => {
    try { await xSave('leadership_meetings', { date: el.querySelector('#liDate').value || ui.date,
      class_id: +el.querySelector('#liClass').value, leader_name: el.querySelector('#liLeader').value,
      kind: el.querySelector('#liKind').value, detail: el.querySelector('#liDetail').value,
      status: 'aberto' }); renderSchool(); toast('Registro salvo. 🎓');
    } catch (e) { toast(dbErrorPT(e)); } };
  el.querySelectorAll('[data-li-done]').forEach(b => b.onclick = async () => {
    await patch('leadership_meetings', '?id=eq.' + b.dataset.liDone, { status: 'atendido' });
    await loadData(); renderSchool(); });
}

/* ---------- 11) Saída Segura ---------- */
function viewSaidaSegura(el) {
  const list = xList('safeExits'); if (!list) return xNeed(el);
  if (ui.ssShift === undefined) ui.ssShift = ui.shiftFilter || '';
  const classes = sortClasses(state.classes.filter(c => c.year === ui.year && classInUnit(c) &&
    (!ui.ssShift || shiftLabel(c) === ui.ssShift)));
  if (ui.ssClass && !classes.some(c => c.id === +ui.ssClass)) ui.ssClass = '';
  const q = paNorm(ui.ssQuery || '');
  const students = state.students.filter(st => studentInUnit(st.id)).filter(st => {
    const c = studentClass(st.id).c;
    return (!ui.ssShift || (c && shiftLabel(c) === ui.ssShift)) &&
      (!ui.ssClass || c?.id === +ui.ssClass) && (!q || paNorm(st.name).includes(q));
  }).sort((a,b)=>a.name.localeCompare(b.name));
  const today = list.filter(x => x.date === ui.date && (!ui.ssClass || x.class_id === +ui.ssClass) &&
    (!q || paNorm(studentById(x.student_id)?.name).includes(q)));
  el.innerHTML = `<div class="card"><h3>🛟 Saída Segura</h3>
  <p class="muted">Ache rápido: filtre por <b>turno</b> e <b>turma</b> ou busque pelo <b>nome</b>.</p>
  <div class="row"><label>Turno <select id="ssShift"><option value="">Todos</option>
    ${['Matutino','Vespertino','Noturno','Integral'].map(x=>`<option ${ui.ssShift===x?'selected':''}>${x}</option>`).join('')}</select></label>
  <label>Turma <select id="ssClass"><option value="">Todas as turmas</option>
    ${classes.map(c=>`<option value="${c.id}" ${+ui.ssClass===c.id?'selected':''}>${esc(classLabelShift(c))}</option>`).join('')}</select></label>
  <label style="flex:2">🔎 Buscar pelo nome <input id="ssQuery" value="${esc(ui.ssQuery||'')}" placeholder="digite parte do nome"></label></div>
  <div class="row"><label style="flex:2">Aluno (${students.length}) <select id="ssStudent">
    ${students.map(st=>`<option value="${st.id}">${esc(st.name)} (${esc(classLabel(studentClass(st.id).c))})</option>`).join('')||'<option value="">Nenhum aluno nesse filtro</option>'}</select></label>
  <label>Horário <input type="time" id="ssTime" value="${new Date().toTimeString().slice(0,5)}"></label>
  <label>Motivo <select id="ssReason"><option>Passando mal</option><option>Consulta / saúde</option>
    <option>Responsável buscou</option><option>Outro</option></select></label></div>
  <label>Detalhe <textarea id="ssDetail" rows="2" placeholder="ex.: dor de cabeça, febre, enjoo…"></textarea></label>
  <div class="row"><label>Quem foi contatado <input id="ssContact"></label>
  <label>Confirmado por <input id="ssConfirmed" placeholder="quem confirmou a saída"></label></div>
  <p><button id="ssAdd">Registrar saída</button></p>
  <h4>Saídas de ${fmtDate(ui.date)} (${today.length})</h4>
  ${today.map(x => { const st = studentById(x.student_id); if (!st) return '';
    const msg = paTemplate('saida_segura', paVars(st, classById(x.class_id), { motivo: x.reason }));
    return `<p>🛟 <b>${esc(st.name)}</b> (${esc(classLabel(classById(x.class_id)))}) — ${esc(x.exit_time || '')}
    · ${esc(x.reason)} ${x.detail ? '· ' + esc(x.detail) : ''} · contato: ${esc(x.contact_name || '—')}
    · confirmação: ${esc(x.confirmed_by || 'pendente')}
    ${canWhatsAppFamilies() && digits(st.guardian_phone)
      ? `<a target="_blank" href="https://wa.me/55${digits(st.guardian_phone)}?text=${encodeURIComponent(msg)}"><button class="secondary">WhatsApp ao responsável</button></a>` : ''}
    </p>`; }).join('') || '<p class="muted">Nenhuma saída hoje nesse filtro.</p>'}
  </div>`;
  el.querySelector('#ssShift').onchange=e=>{ui.ssShift=e.target.value;ui.ssClass='';renderSchool();};
  el.querySelector('#ssClass').onchange=e=>{ui.ssClass=e.target.value;renderSchool();};
  let qt; el.querySelector('#ssQuery').oninput=e=>{clearTimeout(qt);const v=e.target.value;
    qt=setTimeout(()=>{ui.ssQuery=v;renderSchool();
      const i=document.querySelector('#ssQuery'); if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length);}},350);};
  el.querySelector('#ssAdd').onclick = async () => {
    const sid = +el.querySelector('#ssStudent').value, st = studentById(sid);
    if (!sid) return toast('Escolha um aluno no filtro primeiro.');
    try { await xSave('safe_exits', { student_id: sid, class_id: studentClass(sid).c?.id || null,
      date: ui.date, exit_time: el.querySelector('#ssTime').value,
      reason: el.querySelector('#ssReason').value, detail: el.querySelector('#ssDetail').value,
      contact_name: el.querySelector('#ssContact').value || st?.guardian_name || '',
      contact_phone: st?.guardian_phone || '', confirmed_by: el.querySelector('#ssConfirmed').value,
      status: 'registrada' }); renderSchool(); toast('Saída registrada. 🛟');
    } catch (e) { toast(dbErrorPT(e)); } };
  paEnhanceContacts(el);
}

/* ---------- 8) Chat interno ---------- */
function viewChat(el) {
  const list = xList('internalMessages'); if (!list) return xNeed(el);
  const people = paPeople();
  if (!people.length) { el.innerHTML = `<div class="card"><h3>💬 Chat interno</h3>
    <p class="imp-alert">Não encontrei outros usuários da equipe para conversar.
    Se já há professores/coordenação cadastrados, falta rodar o <b>SQL novo (CORRIGIR inteiro)</b> no Supabase —
    é ele que libera a lista segura de nomes/cargos para todos os perfis, inclusive professor.</p></div>`; return; }
  if (!people.some(p=>p.id===ui.chatWith)) {
    const firstUnread=list.find(m=>m.recipient_id===profile.id&&!m.read_at);
    ui.chatWith = firstUnread?.sender_id || people[0].id;
  }
  const sel = ui.chatWith;
  const unreadOf = id => list.filter(m=>m.sender_id===id&&m.recipient_id===profile.id&&!m.read_at).length;
  const thread = list.filter(m => (m.sender_id === profile.id && m.recipient_id === sel) ||
    (m.sender_id === sel && m.recipient_id === profile.id)).reverse();
  el.innerHTML = `<div class="card"><h3>💬 Chat interno</h3>
  <p class="muted">Todos os perfis da equipe enviam e recebem. Mensagem nova acende 🔴 no menu e avisa na tela.</p>
  <div class="row"><label style="flex:2">Conversar com <select id="chWho">${people.map(p =>
    `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${unreadOf(p.id)?'🔴 '+unreadOf(p.id)+' · ':''}${esc(p.name || p.email)} — ${esc(roleLabel(p.role))}</option>`).join('')}</select></label>
  <button class="secondary" id="chRefresh">↻ Atualizar</button></div>
  <div id="chThread" style="max-height:50vh;overflow:auto;margin:.6rem 0">
  ${thread.map(m => `<p style="text-align:${m.sender_id === profile.id ? 'right' : 'left'}">
    <span class="card" style="display:inline-block;padding:.4rem .7rem">${m.subject ? '<b>' + esc(m.subject) + '</b><br>' : ''}
    ${esc(m.body)}<br><small class="muted">${m.sender_id===profile.id?'Você':esc(paPersonName(m.sender_id))} · ${fmtDateTime(m.created_at)}${m.sender_id===profile.id?(m.read_at?' · ✓✓ lida':' · ✓ enviada'):''}</small></span></p>`).join('')
    || '<p class="muted">Nenhuma mensagem ainda. Escreva abaixo e toque em Enviar.</p>'}</div>
  <label>Responder <textarea id="chBody" rows="2" placeholder="Escreva e toque em Enviar (ou Enter)">${esc(ui.chatDraft || '')}</textarea></label>
  <p><button id="chSend">💬 Enviar resposta</button></p></div>`;
  const th=el.querySelector('#chThread'); th.scrollTop=th.scrollHeight;
  el.querySelector('#chWho').onchange = e => { ui.chatWith = e.target.value; ui.chatDraft = ''; renderSchool(); };
  el.querySelector('#chBody').oninput = e => { ui.chatDraft = e.target.value; };
  el.querySelector('#chRefresh').onclick = async () => { await loadData(); renderSchool(); };
  const send = async () => {
    const body = el.querySelector('#chBody').value.trim();
    if (!body) return toast('Escreva a mensagem primeiro.');
    const btn=el.querySelector('#chSend'); btn.disabled=true; btn.textContent='Enviando…';
    try {
      let r = null;
      try { r = await rpc('send_chat_message', { p_recipient_id: sel, p_body: body }); } catch {}
      if (!r?.ok) {
        if (r?.error) throw new Error(r.error);
        await insertMinimal('internal_messages', [{ sender_id: profile.id, recipient_id: sel, body, kind: 'chat' }]);
      }
      ui.chatDraft = '';
      await loadData(); renderSchool(); toast('Mensagem enviada. 💬');
    } catch (e) { btn.disabled=false; btn.textContent='💬 Enviar resposta';
      toast('Não enviou: ' + dbErrorPT(e) + ' Se persistir, rode o SQL novo (CORRIGIR inteiro) uma vez.'); }
  };
  el.querySelector('#chSend').onclick = send;
  el.querySelector('#chBody').onkeydown = e => { if (e.key==='Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  // Marca como lidas as desta conversa (some o 🔴).
  const unreadIds=thread.filter(m=>m.recipient_id===profile.id&&!m.read_at).map(m=>m.id);
  if (unreadIds.length) {
    // Marca lida sem re-renderizar por cima de quem está respondendo.
    thread.forEach(m=>{ if (unreadIds.includes(m.id)) m.read_at=new Date().toISOString(); });
    rpc('mark_chat_read', { p_sender_id: sel }).catch(() =>
      patch('internal_messages','?id=in.('+unreadIds.join(',')+')',
        {read_at:new Date().toISOString()}).catch(()=>{}));
  }
}

/* ---------- 6/7/13) Painel de controle do gestor ---------- */
function paAbsenceAlerts() {
  const rows = typeof absenceAlertRows === 'function' ? absenceAlertRows() : [];
  return rows.map(r => {
    const att = state.attendance.filter(a => a.student_id === r.s.id && a.status === 'falta')
      .map(a => a.date).sort();
    const dowCount = {}; att.forEach(d => { const w = new Date(d + 'T12:00:00').getDay();
      dowCount[w] = (dowCount[w] || 0) + 1; });
    const pattern = Object.entries(dowCount).find(([, c]) => c >= 3);
    return { ...r, patternDay: pattern ? ['domingo','segunda','terça','quarta','quinta','sexta','sábado'][pattern[0]] : '' };
  });
}
function viewControle(el) {
  const alerts = paAbsenceAlerts();
  const attempts = xList('contactAttempts') || [];
  const attemptsToday = attempts.filter(a => (a.created_at || '').slice(0,10) === ui.date);
  const answers = (xList('responseTokens') || []).filter(t => t.answer);
  const follow = state.followups || [];
  const people = paPeople();
  const refs = (Array.isArray(state.protectionReferrals) ? state.protectionReferrals : [])
    .filter(r => !r.deleted_at);
  const conselhoSent = refs.filter(r => ['enviado_conselho','retorno'].includes(r.flow_status || 'enviado_conselho')).length;
  const conselhoOpen = refs.filter(r => !['resolvido','arquivado'].includes(r.status)).length;
  const attShift = a => !ui.shiftFilter || shiftLabel(classById(a.class_id)) === ui.shiftFilter;
  const attToday = state.attendance.filter(a => a.date === ui.date && attShift(a));
  const attOn = (iso, st) => [...new Map(state.attendance
    .filter(a => a.date === iso && a.status === st && attShift(a))
    .map(a => [a.student_id, a])).values()];
  const presentes = attOn(ui.date, 'presente').length;
  const faltas = attOn(ui.date, 'falta').length;
  const warns = (state.warnings || []).filter(w =>
    !ui.shiftFilter || shiftLabel(classById(w.class_id) || studentClass(w.student_id).c) === ui.shiftFilter);
  const warnsToday = warns.filter(w => w.date === ui.date);
  const refDate = r => String(r.sent_conselho_at || r.created_at || '').slice(0, 10);
  const conselhoList = refs.filter(r => ['enviado_conselho','retorno'].includes(r.flow_status || 'enviado_conselho'))
    .sort((a, b) => refDate(b).localeCompare(refDate(a)));
  const attRows = st => attOn(ui.date, st)
    .sort((a, b) => cmpClass(classById(a.class_id), classById(b.class_id)) ||
      (studentById(a.student_id)?.name || '').localeCompare(studentById(b.student_id)?.name || ''))
    .map(a => `<tr><td><b>${esc(studentById(a.student_id)?.name || '')}</b></td>
      <td>${esc(classLabel(classById(a.class_id) || studentClass(a.student_id).c))}</td>
      <td>${esc(shiftLabel(classById(a.class_id)) || '—')}</td>
      <td>${esc(a.recorded_by || 'escola')}</td></tr>`).join('');
  const ctlPanels = `
  ${paStatPanel('conselho', '🏛 Painel do Conselho Tutelar',
    `${conselhoSent} enviado(s) · ${conselhoOpen} em aberto · ${refs.length} no total`,
    paDays7(iso => conselhoList.filter(r => refDate(r) === iso).length),
    `Encaminhamentos enviados (${conselhoList.length})`,
    ['Data', 'Aluno', 'Turma', 'Situação', 'Fluxo', 'Enviado por', 'Faltas no relatório'],
    conselhoList.map(r => `<tr><td>${fmtDate(refDate(r))}</td>
      <td><b>${esc(studentById(r.student_id)?.name || '')}</b></td>
      <td>${esc(classLabel(classById(r.class_id) || studentClass(r.student_id).c))}</td>
      <td>${esc((typeof PROTECTION_STATUS !== 'undefined' && PROTECTION_STATUS[r.status]) || r.status || '—')}</td>
      <td>${esc((typeof FLOW_STATUS !== 'undefined' && FLOW_STATUS[r.flow_status || 'enviado_conselho']) || r.flow_status || '—')}</td>
      <td>${esc(r.sent_conselho_by_name || r.created_by_name || 'escola')}</td>
      <td>${r.absences_count ?? '—'} (${r.unjustified_count ?? '—'} não justificada(s))</td></tr>`).join(''),
    'Nenhum encaminhamento enviado ainda.')}
  ${paAttemptsHtml()}
  ${paStatPanel('presentes', '✅ Painel de presentes',
    `${presentes} presente(s) em ${fmtDate(ui.date)}${ui.shiftFilter ? ' · ' + esc(ui.shiftFilter) : ''}`,
    paDays7(iso => attOn(iso, 'presente').length),
    `Presentes em ${fmtDate(ui.date)} (${presentes})`,
    ['Aluno', 'Turma', 'Turno', 'Registrado por'], attRows('presente'),
    'Nenhum presente registrado nesta data/turno.')}
  ${paStatPanel('faltas', '🚫 Painel de faltas',
    `${faltas} falta(s) em ${fmtDate(ui.date)}${ui.shiftFilter ? ' · ' + esc(ui.shiftFilter) : ''} · 🔔 ${alerts.length} em alerta`,
    paDays7(iso => attOn(iso, 'falta').length),
    `Faltas em ${fmtDate(ui.date)} (${faltas})`,
    ['Aluno', 'Turma', 'Turno', 'Registrado por'], attRows('falta'),
    'Nenhuma falta registrada nesta data/turno.')}
  ${paStatPanel('notificacoes', '📣 Painel de notificações / mediações',
    `${warnsToday.length} hoje · ${warns.length} no total${ui.shiftFilter ? ' · ' + esc(ui.shiftFilter) : ''} · ${warnsToday.filter(w => w.summon_guardian).length} convocação(ões) hoje`,
    paDays7(iso => warns.filter(w => w.date === iso).length),
    `Notificações / mediações de ${fmtDate(ui.date)} (${warnsToday.length})`,
    ['Aluno', 'Turma', 'Ocorrência', 'Gravidade', 'Convocação', 'Registrado por'],
    warnsToday.map(w => `<tr><td><b>${esc(studentById(w.student_id)?.name || '')}</b></td>
      <td>${esc(classLabel(classById(w.class_id) || studentClass(w.student_id).c))}</td>
      <td>${esc(w.occurrence || '')}${w.measure ? '<br><span class="muted">' + esc(w.measure) + '</span>' : ''}</td>
      <td>${esc((typeof SEVERITY !== 'undefined' && SEVERITY[w.severity]) || w.severity || '—')}</td>
      <td>${w.summon_guardian ? '📣 Sim' : 'Não'}</td>
      <td>${esc(w.created_by || 'escola')}</td></tr>`).join(''),
    'Nenhuma notificação/mediação nesta data.')}`;
  const month = ui.date.slice(0,7);
  const naoAtendidos = alerts.filter(r =>
    !attempts.some(a => a.student_id === r.s.id && (a.created_at||'').startsWith(month)) &&
    !follow.some(f => f.student_id === r.s.id && (f.date||'').startsWith(month)));
  el.innerHTML = `<div class="card"><h3>🎛 Painel de controle — gestão</h3>
  <div class="stat-grid">
    <div class="card stat-card" data-ctl-card="conselho"><div class="stat">${conselhoSent}</div>🏛 Conselho Tutelar enviados<br>
      <span class="muted">${conselhoOpen} em aberto · ${refs.length} no total · toque para gráfico e tabela ↓</span></div>
    <div class="card stat-card" data-ctl-card="tentativas"><div class="stat">${attemptsToday.length}</div>📞 Tentativas de contato hoje<br>
      <span class="muted">toque para gráfico e tabela ↓</span></div>
    <div class="card stat-card" data-ctl-card="presentes"><div class="stat">${presentes}</div>✅ Presentes em ${fmtDate(ui.date)}${ui.shiftFilter?' · '+esc(ui.shiftFilter):''}<br>
      <span class="muted">toque para gráfico e tabela ↓</span></div>
    <div class="card stat-card" data-ctl-card="faltas"><div class="stat">${faltas}</div>🚫 Faltas em ${fmtDate(ui.date)}${ui.shiftFilter?' · '+esc(ui.shiftFilter):''}<br>
      <span class="muted">🔔 ${alerts.length} em alerta · ✅❌ ${answers.length} retornos Sim/Não · toque para gráfico e tabela ↓</span></div>
    <div class="card stat-card" data-ctl-card="notificacoes"><div class="stat">${warnsToday.length}</div>📣 Notificações / Mediações hoje<br>
      <span class="muted">${warns.length} no total · toque para gráfico e tabela ↓</span></div>
  </div>
  <p class="muted">👆 Toque em qualquer card acima: abre o gráfico dos últimos 7 dias e a tabela com as informações, igual ao de tentativas.</p>
  ${ctlPanels}
  <h4>✍️ Editar textos automáticos</h4>
  <p class="muted">Vale para todos. Use {responsavel} {aluno} {turma} {escola} {telefone} {data} {hora} {motivo} {detalhe}. Sem link do portal.</p>
  ${Object.keys(PA_TEMPLATES).map(k => { const saved = (xList('messageTemplates') || []).find(t => t.key === k);
    return `<label>${k} <textarea data-tpl="${k}" rows="3">${esc(saved?.body || PA_TEMPLATES[k])}</textarea></label>`; }).join('')}
  <p><button id="tplSave">Salvar textos</button></p>
  <h4>⚠️ Alunos em atenção ainda não acionados / não atendidos (${naoAtendidos.length})</h4>
  <p class="muted">Em alerta de faltas, sem tentativa de contato nem acompanhamento registrados neste mês.</p>
  ${naoAtendidos.map(r => `<p>⚠️ <a href="#" data-hist="${r.s.id}"><b>${esc(r.s.name)}</b></a>
    (${esc(classLabel(r.cls))}) — ${r.streak} seguida(s), ${r.monthAbs} no mês
    <button class="secondary" data-ctl-attn="${r.s.id}">Acionar coordenação disciplinar</button>
    ${canWhatsAppFamilies() && digits(r.s.guardian_phone)
      ? `<a target="_blank" href="https://wa.me/55${digits(r.s.guardian_phone)}?text=${encodeURIComponent(paTemplate('alerta', paVars(r.s, r.cls, { detalhe: r.streak + ' falta(s) seguida(s), ' + r.monthAbs + ' no mês' })))}"><button class="secondary">WhatsApp família</button></a>` : ''}
    </p>`).join('') || '<p class="muted">Ninguém pendente: todo alerta já teve contato ou acompanhamento no mês. 🎉</p>'}
  <h4>🔔 Alerta de faltas (orientação Seduc/GO)</h4>
  <p>3 faltas seguidas sem justificativa abrem o caso de busca ativa. Também sinaliza muitas faltas no mês e
  padrão no mesmo dia da semana. WhatsApp à família no mesmo dia; cada dia fora soma e, ao voltar, vira notificação do dia.</p>
  <table><tr><th>Turma</th><th>Aluno</th><th>Seguidas</th><th>No mês</th><th>Padrão</th><th>Ações</th></tr>
  ${alerts.map(r => `<tr><td>${esc(classLabel(r.cls))}</td>
    <td><a href="#" data-hist="${r.s.id}"><b>${esc(r.s.name)}</b></a></td>
    <td>${r.streak}</td><td>${r.monthAbs}</td><td>${esc(r.patternDay || '—')}</td>
    <td><button class="secondary" data-ctl-attn="${r.s.id}">⚠️ Atenção — coordenação disciplinar</button>
    ${canWhatsAppFamilies() && digits(r.s.guardian_phone)
      ? `<a target="_blank" href="https://wa.me/55${digits(r.s.guardian_phone)}?text=${encodeURIComponent(paTemplate('alerta', paVars(r.s, r.cls, { detalhe: r.streak + ' falta(s) seguida(s), ' + r.monthAbs + ' no mês' })))}"><button class="secondary">WhatsApp família</button></a>` : ''}
    </td></tr>`).join('') || '<tr><td colspan="6">Ninguém em alerta. 🎉</td></tr>'}</table>
  <h4>🚨 Enviar alerta no chat de um usuário responsável</h4>
  <div class="row"><label>Usuário/coordenação <select id="ctlWho">${people.map(p =>
    `<option value="${p.id}">${esc(p.name || p.email)} — ${esc(roleLabel(p.role))}</option>`).join('')}</select></label>
  <label>Tipo <select id="ctlKind"><option>Alerta de falta</option><option>Frequência</option>
    <option>Conselho Tutelar</option><option>Horário</option><option>Ocorrências</option></select></label></div>
  <label>Detalhe <textarea id="ctlBody" rows="2" placeholder="ex.: aluno X, turma Y, 3 faltas seguidas — agir hoje"></textarea></label>
  <p><button id="ctlSend">Enviar alerta no chat</button></p>
  <h4>📋 Relatório de gestão — acompanhamentos (${follow.length})</h4>
  ${follow.slice(0, 50).map(f => `<p>• <b>${esc(studentById(f.student_id)?.name || '')}</b> — ${fmtDate(f.date)}
    · ${esc(f.topics || '')} <span class="muted">(${esc(f.author_name || 'coordenação')})</span></p>`).join('')
    || '<p class="muted">Nenhum acompanhamento.</p>'}
  <h4>✅❌ Retornos Sim/Não recentes</h4>
  ${answers.slice(0, 20).map(t => `<p>${t.answer === 'sim' ? '✅ Sim' : '❌ Não'} —
    ${esc(studentById(t.student_id)?.name || '')} · ${esc(t.context || '')} · ${fmtDateTime(t.answered_at)}</p>`).join('')
    || '<p class="muted">Nenhum retorno ainda.</p>'}
  </div>`;
  paBindCtlPanels(el);
  el.querySelectorAll('[data-hist]').forEach(a => a.onclick = e => { e.preventDefault(); historicoModal(+a.dataset.hist); });
  const sendAlert = async (subject, body) => {
    const who = el.querySelector('#ctlWho').value; if (!who) return toast('Escolha o usuário.');
    await insertMinimal('internal_messages', [{ sender_id: profile.id, recipient_id: who, subject, body, kind: 'alerta' }]);
    await loadData(); renderSchool(); toast('Alerta enviado no chat. 🚨');
  };
  el.querySelector('#ctlSend').onclick = () =>
    sendAlert('🚨 ' + el.querySelector('#ctlKind').value, el.querySelector('#ctlBody').value).catch(e => toast(dbErrorPT(e)));
  el.querySelectorAll('[data-ctl-attn]').forEach(b => b.onclick = () => {
    const s = studentById(+b.dataset.ctlAttn);
    sendAlert('⚠️ Atenção — coordenação disciplinar',
      `Aluno ${s?.name} (${classLabel(studentClass(s?.id).c)}) em alerta de faltas. Ver histórico/prazos e agir hoje.`)
      .catch(e => toast(dbErrorPT(e)));
  });
  el.querySelector('#tplSave').onclick = async () => {
    try { for (const ta of el.querySelectorAll('[data-tpl]'))
        await upsert('message_templates', [{ key: ta.dataset.tpl, body: ta.value }], 'key');
      await loadData(); renderSchool(); toast('Textos salvos para todos. ✍️');
    } catch (e) { toast(dbErrorPT(e)); } };
  paEnhanceContacts(el);
}

/* ---------- 4) Calendário: horários, falta de professor, reposição ---------- */
function paCalendarExtras(el) {
  if (el.querySelector('#paCal')) return;
  const sched = xList('scheduleEntries'), abs = xList('teacherAbsences');
  const div = document.createElement('div'); div.id = 'paCal'; div.className = 'card';
  if (!sched || !abs) { div.innerHTML = '<h3>🕐 Horários e faltas de professores</h3><p>Rode o SQL 28/12 para ativar.</p>'; el.appendChild(div); return; }
  const dow = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
  div.innerHTML = `<h3>🕐 Horário de aulas (professor / turma / horário)</h3>
  <p class="muted">Dias letivos: sábado, domingo e feriado/recesso do calendário <b>não contam</b> na frequência.</p>
  <p>Anexar horário (doc/foto): <input type="file" id="calFile" accept="image/*,.pdf,.doc,.docx">
  <span class="muted">fica em Documentos da escola (Posso ajudar)</span></p>
  <div class="row"><label>Professor(a) <input id="calTeacher" list="calNames"><datalist id="calNames">
    ${xTeacherNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
  <label>Turma <select id="calClass">${xClassOpts(ui.classId)}</select></label>
  <label>Dia <select id="calDow">${[1,2,3,4,5].map(d => `<option value="${d}">${dow[d]}</option>`).join('')}</select></label>
  <label>Início <input type="time" id="calStart"></label><label>Fim <input type="time" id="calEnd"></label>
  <label>Disciplina <input id="calSubject"></label></div>
  <p><button id="calAdd">Adicionar horário</button></p>
  <table><tr><th>Professor</th><th>Turma</th><th>Dia</th><th>Horário</th><th>Disciplina</th><th></th></tr>
  ${sched.map(e => `<tr><td>${esc(e.teacher_name)}</td><td>${esc(classLabel(classById(e.class_id)))}</td>
    <td>${dow[e.weekday] || ''}</td><td>${esc(e.time_start || '')}–${esc(e.time_end || '')}</td>
    <td>${esc(e.subject || '')}</td><td><button class="secondary" data-cal-del="${e.id}">Excluir</button></td></tr>`).join('')
    || '<tr><td colspan="6">Nenhum horário cadastrado.</td></tr>'}</table>
  <h4>🚫 Falta de professor / aulas perdidas / reposição</h4>
  <div class="row"><label>Professor(a) <input id="taTeacher" list="calNames"></label>
  <label>Turma <select id="taClass">${xClassOpts(ui.classId)}</select></label>
  <label>Data <input type="date" id="taDate" value="${ui.date}"></label>
  <label>Aulas perdidas <input type="number" id="taLessons" value="1" min="0"></label></div>
  <label>Motivo <input id="taReason"></label>
  <label>Sugestão de reposição (pedagógico) <input id="taReplace" placeholder="ex.: repor na sexta, 2 últimas aulas"></label>
  <p><button id="taAdd">Aplicar falta ao professor</button></p>
  <table><tr><th>Professor</th><th>Turma</th><th>Data</th><th>Aulas perdidas</th><th>Reposição sugerida</th></tr>
  ${abs.map(a => `<tr><td>${esc(a.teacher_name)}</td><td>${esc(classLabel(classById(a.class_id)))}</td>
    <td>${fmtDate(a.date)}</td><td><b>${a.lessons_lost || 0}</b></td><td>${esc(a.replacement_suggestion || '—')}</td></tr>`).join('')
    || '<tr><td colspan="5">Nenhuma falta de professor.</td></tr>'}</table>
  <p><b>Total de aulas perdidas:</b> ${abs.reduce((x, a) => x + (+a.lessons_lost || 0), 0)}</p>`;
  el.appendChild(div);
  div.querySelector('#calAdd').onclick = async () => {
    try { await xSave('schedule_entries', { teacher_name: div.querySelector('#calTeacher').value,
      class_id: +div.querySelector('#calClass').value, weekday: +div.querySelector('#calDow').value,
      time_start: div.querySelector('#calStart').value, time_end: div.querySelector('#calEnd').value,
      subject: div.querySelector('#calSubject').value, shift: ui.shiftFilter || '' });
      renderSchool(); } catch (e) { toast(dbErrorPT(e)); } };
  div.querySelectorAll('[data-cal-del]').forEach(b => b.onclick = async () => {
    await del('schedule_entries', '?id=eq.' + b.dataset.calDel); await loadData(); renderSchool(); });
  div.querySelector('#taAdd').onclick = async () => {
    try { await xSave('teacher_absences', { teacher_name: div.querySelector('#taTeacher').value,
      class_id: +div.querySelector('#taClass').value, date: div.querySelector('#taDate').value || ui.date,
      lessons_lost: +div.querySelector('#taLessons').value || 0, reason: div.querySelector('#taReason').value,
      replacement_suggestion: div.querySelector('#taReplace').value, status: 'registrada' });
      renderSchool(); toast('Falta do professor registrada.'); } catch (e) { toast(dbErrorPT(e)); } };
  div.querySelector('#calFile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const path = 'horario-' + Date.now() + '-' + f.name.replace(/[^\w.-]/g, '_');
    try {
      const res = await fetch(CFG.url + '/storage/v1/object/documentos-escola/' + path, {
        method: 'POST', headers: { apikey: CFG.anon, Authorization: 'Bearer ' + schoolSession.access_token,
          'Content-Type': f.type || 'application/octet-stream' }, body: f });
      if (!res.ok) throw new Error('Upload recusado. Rode o SQL 28/12.');
      await xSave('school_documents', { title: 'Horário: ' + f.name, kind: 'horario',
        storage_path: path, version: String(Date.now()) });
      renderSchool(); toast('Horário anexado. 🕐');
    } catch (err) { toast(dbErrorPT(err)); } };
}
/* Injeta extras no Calendário e aviso Seduc no Alerta */
new MutationObserver(() => {
  if (!state || !schoolSession) return;
  const view = document.querySelector('#view'); if (!view) return;
  if (ui.view === 'calendario') paCalendarExtras(view);
  if (ui.view === 'alerta' && !view.querySelector('#paSeduc')) {
    const d = document.createElement('div'); d.id = 'paSeduc'; d.className = 'card';
    d.innerHTML = `<b>Alerta de faltas — orientação Seduc/GO:</b> 3 faltas seguidas sem justificativa abrem o caso
    de busca ativa. Também sinaliza muitas faltas no mês e padrão no mesmo dia da semana. Clique no aluno para
    turma, histórico, prazos e acompanhamento. WhatsApp à família no mesmo dia; cada dia fora soma e, ao voltar,
    vira notificação do dia para a coordenação. ${isGestor() ? 'Gestão: veja também o 🎛 Painel de controle.' : ''}`;
    view.prepend(d);
  }
}).observe(document.documentElement, { childList: true, subtree: true });

/* Tentativas de contato no perfil/histórico e no Conselho */
new MutationObserver(() => {
  if (!state || !schoolSession) return;
  const card = document.querySelector('#modalCard');
  if (card && !card.querySelector('#paAttempts')) {
    const name = card.querySelector('h3')?.textContent || '';
    const stu = state.students?.find(s => name.includes(s.name));
    if (stu) {
      const list = (xList('contactAttempts') || []).filter(a => a.student_id === stu.id);
      const ans = (xList('responseTokens') || []).filter(t => t.student_id === stu.id && t.answer);
      const d = document.createElement('div'); d.id = 'paAttempts'; d.className = 'card';
      d.innerHTML = `<h4>📞 Tentativas de contato com o responsável: ${list.length}</h4>` +
        list.slice(0, 10).map(a => `<p>${a.channel === 'ligacao' ? '📞 Ligação' : '💬 WhatsApp'} — ${fmtDateTime(a.created_at)} · ${esc(a.context || '')} · ${esc((state.profiles||[]).find(p=>p.id===a.created_by)?.name || '')}</p>`).join('') +
        ans.map(t => `<p>${t.answer === 'sim' ? '✅ Sim' : '❌ Não'} — retorno do responsável ${fmtDateTime(t.answered_at)}</p>`).join('');
      card.appendChild(d);
    }
  }
  if (ui.view === 'conselho') {
    const view = document.querySelector('#view');
    if (view && !view.querySelector('#paConselhoAttempts')) {
      const list = xList('contactAttempts') || [];
      const d = document.createElement('div'); d.id = 'paConselhoAttempts'; d.className = 'card';
      d.innerHTML = `<h4>📞 Tentativas de contato registradas (para o relatório do Conselho): ${list.length}</h4>` +
        list.slice(0, 30).map(a => `<p>${esc(studentById(a.student_id)?.name || '')} — ${a.channel === 'ligacao' ? 'ligação' : 'WhatsApp'} ${fmtDateTime(a.created_at)}</p>`).join('');
      view.appendChild(d);
    }
  }
}).observe(document.documentElement, { childList: true, subtree: true });
