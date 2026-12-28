'use strict';
/* Permanência Ativa — Família × Escola × Rede de Proteção (versão externa, banco único no Supabase.
   Sem build: fala direto com a API REST/Auth do Supabase. */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const digits = s => String(s ?? '').replace(/\D/g, '');
const todayISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); };
const fmtDate = iso => iso ? iso.split('-').reverse().join('/') : '';
const fmtDateTime = iso => iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const maskCpf = cpf => { const d = digits(cpf); return d.length === 11 ? d.slice(0,3) + '.***.***-' + d.slice(9) : (d ? '***' : '—'); };
const APP_VERSION = '2026.12.28.12';

const BRAND_NAME = 'Permanência Ativa';
const BRAND_TAGLINE = 'Família × Escola × Rede de Proteção';
const BRAND_FULL = BRAND_NAME + ' — ' + BRAND_TAGLINE;
const BRAND_AUTHOR = 'Autor: Lucas Henrique. Professor e assistente social';
const brandLogoHtml = (cls = 'brand-logo') =>
  `<img class="${cls}" src="logo.webp" alt="Logo ${BRAND_FULL} — ${BRAND_AUTHOR}">`;
const brandFooterHtml = () => `<p class="brand-author">${BRAND_AUTHOR}</p>`;
const printBrandHeader = (title, subtitle = '') => {
  const logoUrl = new URL('logo.webp', location.href).href;
  const escola = state?.settings?.school_name;
  return `<div style="text-align:center;border-bottom:3px solid #0b5d4e;padding-bottom:10px;margin-bottom:14px">
    <img src="${logoUrl}" alt="Logo ${BRAND_FULL}" style="width:340px;max-width:85%;max-height:190px;object-fit:contain">
    <h1 style="margin:6px 0 2px;color:#0b5d4e">${esc(title)}</h1>
    ${escola ? `<p style="margin:2px 0"><b>${esc(escola)}</b></p>` : ''}
    ${subtitle ? `<p style="margin:2px 0">${esc(subtitle)}</p>` : ''}
    <p style="margin:2px 0;color:#555;font-size:12px">${BRAND_AUTHOR} · impresso em ${fmtDate(todayISO())}</p></div>`;
};
const brandSignature = () => `\n\n— ${BRAND_FULL}`;

const LGPD_VERSION = '2026-12-27-v1';
const LGPD_TEXT = 'Ciência LGPD e proteção de dados: ao usar o Permanência Ativa, você acessa dados pessoais de alunos e responsáveis (nome, CPF, telefone, faltas, notificações/mediações e documentos) apenas para a finalidade escolar de busca ativa e permanência. É proibido copiar, fotografar, compartilhar ou usar esses dados fora do trabalho da escola/rede de proteção, e cada acesso fica registrado (quem, quando e papel). Ao continuar, você declara ciência dessas regras (LGPD — Lei 13.709/2018).';

/* ---------- Auth: trava anti-clique + erros em pt-BR ---------- */
let authBusy=false;
function authErrorPT(e){
 const m=String(e?.message||e||'');
 const rate=m.match(/only request this after\s*(\d+)\s*second/i)||m.match(/after\s*(\d+)\s*seconds?/i);
 if(rate||/429|rate.?limit|too many/i.test(m)) return {rate:rate?+rate[1]:10,msg:`Por segurança, aguarde ${rate?rate[1]:10} segundos e tente uma vez só.`};
 if(/invalid login credentials|invalid.*password/i.test(m)) return {msg:'E-mail ou senha não conferem. Confira e tente uma vez só.'};
 if(/already registered|already exists|user.*exists/i.test(m)) return {msg:'Esse e-mail já tem conta. Entre com sua senha ou use "Esqueci minha senha".'};
 if(/email not confirmed|not confirmed/i.test(m)) return {msg:'Conta ainda não liberada: entre com e-mail, crie sua senha e digite o código de acesso que a coordenação mandou.'};
 if(/otp|token.*(expired|invalid)|expired.*token|invalid.*code/i.test(m)) return {msg:'Código inválido ou vencido. Confira a mensagem da coordenação ou peça um código novo (ela gera na hora, em Usuários).'};
 if(/redirect|site url|not allowed/i.test(m)) return {msg:'Entre com e-mail, senha e o código de acesso que a coordenação mandou — sem link de e-mail.'};
 if(/weak password|password.*(short|least)/i.test(m)) return {msg:'Senha fraca ou curta: use pelo menos 6 caracteres.'};
 if(/invalid email/i.test(m)) return {msg:'E-mail inválido. Confira o endereço.'};
 return {msg:m||'Não consegui. Tente uma vez só.'};
}
async function withAuth(btn,fn){
 if(authBusy) return; authBusy=true;
 const label=btn?btn.textContent:'';
 if(btn){btn.disabled=true;btn.textContent='Aguarde...';}
 try{ await fn(); }
 catch(e){
   const a=authErrorPT(e); toast(a.msg);
   if(a.rate&&btn){ let n=a.rate; btn.textContent=`Aguarde ${n}s...`;
     await new Promise(r=>{const iv=setInterval(()=>{n--; if(n<=0){clearInterval(iv);r();} else btn.textContent=`Aguarde ${n}s...`;},1000);}); }
 } finally { authBusy=false; if(btn&&document.body.contains(btn)){btn.disabled=false;btn.textContent=label;} }
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); setTimeout(() => t.classList.add('hidden'), 3800); }

/* ---------- Configuração ---------- */
function getConfig() {
  const saved = JSON.parse(localStorage.getItem('ba_config') || 'null');
  const file = window.BUSCA_ATIVA_CONFIG || {};
  return {
    url: (saved?.url || file.supabaseUrl || '').replace(/\/$/, ''),
    anon: saved?.anon || file.supabaseAnonKey || ''
  };
}
let CFG = getConfig();

/* ---------- Sessões ---------- */
let schoolSession = JSON.parse(localStorage.getItem('ba_school') || 'null'); // {access_token, refresh_token, user}
let guardianToken = localStorage.getItem('ba_guardian_token') || '';
let profile = null; // {id,email,name,role}
const ROLE_LABEL = { adm: 'ADM', gestor: 'Gestor(a)', coordenacao: 'Coordenação', coordenador_turno: 'Coordenador(a) de turno', professor: 'Professor(a)', protecao: 'Rede de proteção', secretaria: 'Secretaria' };
const roleLabel = r => ROLE_LABEL[r] || 'Professor(a)';
// Rede externa (Conselho Tutelar): portal próprio, só casos encaminhados.
const isProtecao = () => profile?.role === 'protecao';
// Acesso amplo (ADM ou coordenação): alunos/pais, importar, provas, conselho…
const isAdmRole = () => ['adm','gestor','coordenacao','coordenador_turno'].includes(profile?.role);
const isGestor = () => ['adm','gestor'].includes(profile?.role);
// Coordenador faz (quase) tudo: só não exclui/altera/rebaixa o ADM
// nem vira ADM. Só o ADM cria/remove outro ADM.
const isSuperAdm = () => profile?.role === 'adm';
// Secretaria: cadastro de alunos/contatos, importar, atestados e
// acompanhamento do Conselho/Rede (gera, anexa foto, edita com
// auditoria). NÃO aprova recado, não decide portal/Conselho, não
// exclui relatório, não vê pedagógico interno/busca ativa restrita.
const isSecretaria = () => profile?.role === 'secretaria';
const isCadastroRole = () => isAdmRole() || isSecretaria();
/* ---------- Permissões por módulo (por usuário) ----------
   Coordenação/ADM marca em Usuários o que cada pessoa libera ou
   bloqueia (tópicos igual às turmas) + "liberar tudo". Sem marcação
   (permissions null), vale o padrão do papel: professor já vem
   BLOQUEADO em notificação/mediação, alerta de faltas, Conselho, Rede,
   faltas em provas, WhatsApp/famílias, retorno de responsável,
   portal dos responsáveis, atestados e acompanhamentos de todos.
   Professor continua: chamada, alunos com falta (sem contato), boletim,
   recados da coordenação, recado p/ turma (aprovação) e enviar
   acompanhamento/bilhete para a coordenação. */
const MODULE_PERMS = [
  ['chamada','✅ Chamada'], ['faltosos','🚫 Alunos com falta hoje'],
  ['alerta','🔔 Alerta de faltas'], ['provas','📄 Faltaram provas'],
  ['advertencias','⚠️ Notificações / Mediações (ver/aplicar)'], ['boletim','📊 Boletim do dia'],
  ['conselho','🏛 Conselho Tutelar'], ['redeprotecao','🛡 Rede de Proteção'],
  ['atestados','🩺 Atestados'], ['informativos','📢 Informativos'],
  ['calendario','🗓 Calendário'], ['importar','📥 Importar'],
  ['usuarios','👥 Usuários e ajustes'], ['professores','👩‍🏫 Professores'],
  ['pedagogico','🧭 Acompanhamento pedagógico (gestão)'],
  ['recados','📣 Recados da coordenação'], ['recadosturma','📝 Recados para a turma'],
  ['acompanhamento','📋 Acompanhamento do professor (enviar p/ coordenação)'],
  ['acompanhamentos','👀 Ver acompanhamentos de todos'],
  ['portalpais','👨‍👩‍👧 Portal dos responsáveis'],
  ['atrasados','⏰ Atrasados do dia'], ['corredor','🚶 Corredor'],
  ['leitor','📷 Leitor inteligente da chamada'], ['mediacaoprof','🤝 Mediação Professores'],
  ['possoajudar','💡 Posso ajudar'], ['lgpd','🔐 LGPD — pode / não pode'],
  ['lideranca','🎓 Reunião de Liderança'], ['saidasegura','🛟 Saída Segura'],
  ['chat','💬 Chat interno'], ['controle','🎛 Painel de controle (gestão)'],
  ['whatsapp_familias','💬 WhatsApp / contato com famílias'],
  ['retorno_responsavel','↩️ Retorno de responsável (ciente/justificativa)'],
];
const PROF_BLOCKED = ['alerta','provas','advertencias','conselho','redeprotecao',
  'atestados','importar','usuarios','professores','pedagogico','acompanhamentos',
  'portalpais','atrasados','corredor','whatsapp_familias','retorno_responsavel','mediacaoprof','controle','saidasegura'];
const SEC_BLOCKED = ['usuarios','professores','pedagogico','acompanhamento',
  'acompanhamentos','recados','recadosturma','atrasados','corredor'];
function defaultModulePerm(role, key) {
  if (['adm','gestor','coordenacao','coordenador_turno'].includes(role)) return true;
  if (role === 'professor') return !PROF_BLOCKED.includes(key);
  if (role === 'secretaria') return !SEC_BLOCKED.includes(key);
  return false; // protecao: portal próprio, só encaminhados
}
function permOf(person, key) {
  if (!person) return false;
  const perms = person.permissions;
  if (perms && typeof perms === 'object' && typeof perms[key] === 'boolean')
    return perms[key];
  return defaultModulePerm(person.role, key);
}
function canModule(key) {
  if (isAdmRole()) return true;
  // Chat interno: toda a equipe envia/responde, mesmo se uma
  // permissão salva antiga dizia o contrário.
  if (key === 'chat' && ['professor','secretaria'].includes(profile?.role)) return true;
  return permOf(profile, key);
}
const canWhatsAppFamilies = () => canModule('whatsapp_familias');
function permissionsHtml(prefix, person) {
  const role = person?.role || 'professor';
  return `<div class="perm-box"><p class="muted" style="margin:.4rem 0 .2rem">
    <b>🔐 O que esta pessoa pode acessar</b> (marque para liberar, desmarque para bloquear).
    ${role === 'professor' ? 'Professor já vem <b>bloqueado</b> em notificação/mediação, alerta, Conselho, Rede, provas, WhatsApp/famílias e retorno de responsável — libere só se for exceção.' : ''}</p>
    <label class="checkline"><input type="checkbox" data-perm-all="${prefix}">
      Liberar <b>tudo</b> para esta pessoa</label>
    <div>${MODULE_PERMS.map(([k, label]) =>
      `<label class="checkline"><input type="checkbox" data-perm="${prefix}:${k}"
        ${permOf(person, k) ? 'checked' : ''}> ${label}</label>`).join('')}</div></div>`;
}
function collectPermissions(el, prefix) {
  const all = el.querySelector(`[data-perm-all="${prefix}"]`);
  const out = {};
  MODULE_PERMS.forEach(([k]) => {
    const cb = el.querySelector(`[data-perm="${prefix}:${k}"]`);
    out[k] = !!(all?.checked || cb?.checked);
  });
  return out;
}
function bindPermAll(el) {
  el.querySelectorAll('[data-perm-all]').forEach(all => all.onchange = () => {
    el.querySelectorAll(`[data-perm^="${all.dataset.permAll}:"]`)
      .forEach(cb => { cb.checked = all.checked; });
  });
}
let state = null;   // dados carregados
let ui = { shiftFilter: localStorage.getItem('ba_shift_filter') || '', view: 'painel', classId: null, date: localStorage.getItem('ba_date_filter') || todayISO(), year: new Date().getFullYear(), alertMin: 3, conselhoFrom: '', conselhoTo: '', childId: null, portalClassId: null, portalStudentId: null, portalAccessCpf: '', portalAccessSearch: '', justClassFilter: '', unitId: '', protectionClassFilter: '', protectionStatusFilter: '', protectionOpenId: null, atestadoClassFilter: '', boletimClassId: '', profSearch: '', pedTeacherId: '', pedTab: 'acomp', pedTopics: [], classNoticeTopics: [], classNoticeClassId: null, followSignal: '', pedSignal: 'azul', alertClassId: '', alertSort: 'turma', alertMonth: '', noticeMonths: {}, occKind: 'atrasado', occClassId: null, occSearch: '', pedAction: '', pedPosture: [], portalSearch: '', portalShift: '', guardianTopics: [] };

async function api(path, opts = {}) {
  const headers = { apikey: CFG.anon, 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (schoolSession?.access_token) headers.Authorization = 'Bearer ' + schoolSession.access_token;
  else headers.Authorization = 'Bearer ' + CFG.anon;
  if (guardianToken && !schoolSession) headers['x-guardian-token'] = guardianToken;
  if (opts.prefer) headers.Prefer = opts.prefer;
  const res = await fetch(CFG.url + path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error(data?.message || data?.msg || data?.error_description || ('Erro ' + res.status));
  return data;
}
const rest = (table, query = '') => api('/rest/v1/' + table + query);
// Sem limite de alunos/notificações/mediações/registros: busca em páginas até acabar.
async function restAll(table, query = '?select=*') {
  const page = 1000; let all = [], offset = 0;
  for (;;) {
    const sep = query.includes('?') ? '&' : '?';
    const rows = await rest(table, `${query}${sep}limit=${page}&offset=${offset}`);
    all = all.concat(rows);
    if (rows.length < page) break;
    offset += page;
  }
  return all;
}
async function insert(table, rows) { return api('/rest/v1/' + table, { method: 'POST', body: rows, prefer: 'return=representation' }); }
async function insertMinimal(table, rows) { return api('/rest/v1/' + table, { method: 'POST', body: rows, prefer: 'return=minimal' }); }
async function upsert(table, rows, conflict) { return api('/rest/v1/' + table + '?on_conflict=' + conflict, { method: 'POST', body: rows, prefer: 'resolution=merge-duplicates,return=representation' }); }
async function patch(table, query, body) { return api('/rest/v1/' + table + query, { method: 'PATCH', body, prefer: 'return=representation' }); }
async function del(table, query) { return api('/rest/v1/' + table + query, { method: 'DELETE' }); }
async function rpc(fn, args) { return api('/rest/v1/rpc/' + fn, { method: 'POST', body: args }); }

/* ---------- Erros do banco em pt-BR + colunas de migração ---------- */
// BEGIN adaptive-helpers
function dbErrorPT(e) {
  const m = String(e?.message || e || '');
  if (/row-level security|violates row-level|permission denied|not authorized|403/i.test(m))
    return 'O banco não permitiu esta ação para o seu usuário. Confira se a turma está liberada para você e peça à coordenação para rodar o SQL atualizar-realtime.sql no Supabase.';
  if (/Could not find the .* column|column .* does not exist|schema cache|PGRST204/i.test(m))
    return 'Falta uma atualização no banco: peça à coordenação/ADM para rodar o SQL atualizar-realtime.sql (ou o CORRIGIR-portal-pais.sql) no Supabase e tente de novo. O que você escreveu continua na tela.';
  if (/duplicate key|unique constraint|already exists/i.test(m))
    return 'Já existe um registro igual para este aluno hoje (limite de 1 por dia).';
  if (/foreign key|violates foreign/i.test(m))
    return 'Aluno ou turma não encontrado no banco. Atualize a tela e tente de novo.';
  if (/JWT|token.*expired|invalid.*token|401/i.test(m))
    return 'Sua sessão venceu. Saia e entre de novo.';
  if (/Failed to fetch|NetworkError|network|offline/i.test(m))
    return 'Sem conexão com o banco agora. Confira a internet e tente de novo — o que você escreveu continua na tela.';
  if (/Só a coordenação|portal dos responsáveis|Conselho/i.test(m)) return m;
  return m || 'Não consegui salvar. Tente de novo.';
}
function missingColumnOf(e) {
  const m = String(e?.message || e || '');
  const hit = m.match(/Could not find the '([a-z_]+)' column/i)
    || m.match(/column (?:[a-z_]+\.)?"?([a-z_]+)"? does not exist/i)
    || m.match(/'([a-z_]+)' column of/i);
  return hit ? hit[1] : null;
}
// Salva removendo, uma a uma, só colunas OPCIONAIS que o banco ainda
// não tem (migração não rodada). Nunca remove campo essencial nem
// finge sucesso: se outra coisa falhar, o erro sobe traduzido.
async function insertAdaptive(table, row, optionalCols, insertFn) {
  const doInsert = insertFn || (r => insert(table, [r]));
  let cur = { ...row }; const removed = [];
  for (let i = 0; i < 8; i++) {
    try { return { rows: await doInsert(cur), removed }; }
    catch (e) {
      const col = missingColumnOf(e);
      if (!col || !(optionalCols || []).includes(col) || !(col in cur)) throw e;
      delete cur[col]; removed.push(col);
    }
  }
  throw new Error('Não consegui salvar: muitas colunas faltando no banco.');
}
async function patchAdaptive(table, query, body, optionalCols) {
  let cur = { ...body }; const removed = [];
  for (let i = 0; i < 8; i++) {
    try { return { rows: await patch(table, query, cur), removed }; }
    catch (e) {
      const col = missingColumnOf(e);
      if (!col || !(optionalCols || []).includes(col) || !(col in cur)) throw e;
      delete cur[col]; removed.push(col);
    }
  }
  throw new Error('Não consegui salvar: muitas colunas faltando no banco.');
}
// END adaptive-helpers

async function audit(action, details) {
  if (!schoolSession) return;
  try { await insert('audit_log', [{ actor: profile?.name || profile?.email || 'escola', action, details: details || '' }]); } catch {}
}

/* ---------- Auth escola ---------- */
async function schoolSignUp(email, password) {
  return api('/auth/v1/signup', { method: 'POST', body: { email, password } });
}
async function schoolSignIn(email, password) {
  const data = await api('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  schoolSession = data; guardianToken = '';
  localStorage.setItem('ba_school', JSON.stringify(data));
  localStorage.removeItem('ba_guardian_token');
  return data;
}
// Acesso da escola SEM confirmação por e-mail (27/12, pedido do Lil):
// a coordenação/ADM adiciona a pessoa em Usuários e a plataforma gera
// um código curto (ex.: K7P-2QX). A mensagem de boas-vindas pronta
// (link + e-mail + código) vai por WhatsApp/cópia. A pessoa digita
// e-mail, cria a senha dela e digita o código: o banco confere o
// código (hash, uso único, 30 dias) e cria/confirma a conta já com
// a senha escolhida, resgatando papel/turmas/multi-cargo do convite.
const APP_PUBLIC_URL = 'https://SEU-SITE.example.org';
function inviteWelcomeMessage(inv, code) {
  const entrada = inv.role === 'protecao' ? 'Sou da Rede proteção' : 'Sou da escola';
  return `Olá, ${inv.name || ''}! Bem-vindo(a) ao Permanência Ativa — Família × Escola × Rede de Proteção.\n` +
    `Você foi convidado(a) como ${roleLabel(inv.role)}${inv.role2 ? ' + ' + roleLabel(inv.role2) : ''}.\n\n` +
    `1) Abra o app: ${APP_PUBLIC_URL}\n` +
    `2) Toque em "${entrada}"\n` +
    `3) Digite seu e-mail: ${inv.email}\n` +
    `4) Crie uma senha sua (mínimo 6 caracteres) no campo Senha\n` +
    `5) Digite o código de acesso: ${code}\n` +
    `6) Toque em "Entrar com código e criar senha"\n\n` +
    `O código vale por 30 dias e só pode ser usado uma vez. Depois, é só entrar com e-mail + sua senha.\n\n` +
    LGPD_TEXT;
}
async function generateInviteCode(inviteId) {
  const r = await rpc('generate_invite_access_code', { p_invite_id: inviteId });
  if (!r?.ok) throw new Error(r?.error ||
    'Não gerei o código. Rode o SQL atualizar-2026-12-27e.sql no Supabase.');
  return r;
}
function showInviteWelcome(inv, code) {
  const msg = inviteWelcomeMessage(inv, code);
  modal(`<h3>🎉 Código de acesso gerado</h3>
    <p><b>${esc(inv.name || inv.email)}</b> · ${esc(inv.email)} · ${roleLabel(inv.role)}</p>
    <p style="font-size:1.6rem;letter-spacing:.15em"><b>${esc(code)}</b></p>
    <p class="muted">Mensagem de boas-vindas pronta: copie e mande no WhatsApp.
    O código vale 30 dias, uso único. Se precisar, gere outro em Usuários (o antigo morre).</p>
    <textarea id="invWelcomeTxt" rows="12" style="width:100%">${esc(msg)}</textarea>
    <p><button id="invWelcomeCopy">📋 Copiar mensagem de boas-vindas</button></p>`);
  const b = document.querySelector('#invWelcomeCopy');
  if (b) b.onclick = () => copyText(msg);
  copyText(msg);
}
// Redefinir senha = gerar código novo (sem e-mail): cria/atualiza o
// convite da pessoa com o papel/turmas atuais e mostra as boas-vindas.
// Ao digitar e-mail + senha nova + código, a senha é trocada no banco.
async function resetAccessByCode(person, classIds) {
  const row = { email: String(person.email || '').toLowerCase(),
    name: person.name || '', subject: person.subject || '',
    role: person.role || 'professor', shift: '', role2: '', shift2: '',
    class_ids: classIds || [], created_by: profile?.name || profile?.email || '',
    all_classes: !!person.all_classes };
  if (person.unit_id) row.unit_id = person.unit_id;
  await upsert('invited_users', [row], 'email');
  const rows = await rest('invited_users',
    '?select=*&email=eq.' + encodeURIComponent(row.email));
  if (!rows[0]) throw new Error('Não achei o convite para gerar o código.');
  const r = await generateInviteCode(rows[0].id);
  await audit('Gerou código para redefinir senha', row.email);
  showInviteWelcome({ ...rows[0], name: row.name, role: row.role }, r.code);
}
// Volta do link do e-mail: tokens vêm no # da URL. Guarda a sessão,
// limpa o # (não fica token na barra) e marca para criar senha.
function captureAuthHash() {
  if (location.hash && /error=|error_code=/.test(location.hash)) {
    // Link do e-mail vencido ou URL de retorno não liberada no
    // Supabase: não trava em página de erro — volta para a entrada
    // e orienta o código de 6 dígitos.
    history.replaceState(null, '', location.pathname + location.search);
    setTimeout(() => toast('Esse link antigo não vale mais. Entre com e-mail, crie sua senha e digite o código de acesso que a coordenação mandou.'), 300);
    return false;
  }
  if (!location.hash || !location.hash.includes('access_token')) return false;
  const q = new URLSearchParams(location.hash.slice(1));
  const access = q.get('access_token'), refresh = q.get('refresh_token');
  if (!access) return false;
  let user = null;
  try {
    const payload = JSON.parse(atob(access.split('.')[1]
      .replace(/-/g, '+').replace(/_/g, '/')));
    user = { id: payload.sub, email: payload.email || '' };
  } catch {}
  schoolSession = { access_token: access, refresh_token: refresh, user };
  guardianToken = '';
  localStorage.setItem('ba_school', JSON.stringify(schoolSession));
  localStorage.removeItem('ba_guardian_token');
  if (user?.email && ['recovery','invite'].includes(q.get('type') || ''))
    localStorage.setItem('ba_must_change_' + user.email.toLowerCase(), '1');
  history.replaceState(null, '', location.pathname + location.search);
  return true;
}
async function refreshSchool() {
  if (!schoolSession?.refresh_token) return false;
  try {
    const data = await api('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: schoolSession.refresh_token } });
    schoolSession = data; localStorage.setItem('ba_school', JSON.stringify(data)); return true;
  } catch { return false; }
}
async function logout() {
  // Responsável clicando em Sair: registra 'saiu' antes de limpar o token.
  // (Fechar a aba/app sem sair não registra — a sessão fica conectada.)
  if (guardianToken && !schoolSession) {
    try { await rpc('guardian_logout', {}); } catch {}
  }
  if (typeof stopSync === 'function') stopSync();
  schoolSession = null; guardianToken = ''; profile = null; state = null;
  localStorage.removeItem('ba_school'); localStorage.removeItem('ba_guardian_token');
  localStorage.removeItem('ba_guardian_cpf');
  checkForUpdate();
render();
}

/* ---------- Carregar dados ---------- */
async function loadProfile() {
  const rows = await rest('profiles', '?select=*&id=eq.' + schoolSession.user.id);
  profile = rows[0] || null;
  return profile;
}
async function loadData() {
  const isAdm = isAdmRole();
  const isCad = isCadastroRole(); // + secretaria (cadastro/Conselho)
  const [units, classes, enrollments, attendance, warnings, notices, events, calendar, settings, students, observations, accessLog, specialStudents, followups, pedAlerts, profiles, teacherClasses, parentFollowups, protectionReferrals, protectionUpdates, referralAttachments, pedagogicalFollowups, teacherNotices, teacherNoticeReads, collectiveJustifications, studentContacts, teacherPedNotices, activeSearch, protectionPresent, classNotices, classNoticesParent, protectionAudit, accessLogSchool, lgpdAcks, occurrences, guardianVisits, userRoles, guardianConversations, teacherMediations, scheduleEntries, teacherAbsences, schoolDocuments, internalMessages, leadershipMeetings, safeExits, contactAttempts, messageTemplates, responseTokens, chatDirectory] = await Promise.all([
    restAll('units', '?select=*&order=name').catch(() => null), // null = migração unidades não rodou
    restAll('classes', '?select=*&order=year.desc,name'),
    restAll('enrollments', '?select=*&order=call_number'),
    restAll('attendance', '?select=*&order=date.desc'),
    canModule('advertencias') ? restAll('warnings', '?select=*&order=date.desc,created_at.desc') : Promise.resolve([]),
    restAll('notices', '?select=*&order=created_at.desc'),
    canModule('retorno_responsavel') ? restAll('guardian_events', '?select=*&order=created_at.desc') : Promise.resolve([]),
    restAll('calendar_events', '?select=*&order=date'),
    rest('settings', '?select=*'),
    isCad ? restAll('students', '?select=*&order=name') : restAll('students_safe', '?select=*&order=name'),
    // Observações orais: se a migração ainda não rodou, lista vazia (não trava).
    restAll('observations', '?select=*&order=date.desc,created_at.desc').catch(() => []),
    // Acessos dos pais: só ADM/coordenação lê (RLS). null = migração não rodou.
    isCad ? restAll('guardian_access_log', '?select=*&order=created_at.desc').catch(() => null)
          : Promise.resolve([]),
    // Turma especial: null = migração atualizar-turma-especial.sql não rodou.
    restAll('special_class_students', '?select=*').catch(() => null),
    // Acompanhamento/alerta pedagógico: null = migração não rodou.
    restAll('student_followups', '?select=*&order=date.desc,created_at.desc').catch(() => null),
    restAll('pedagogical_alerts', '?select=*&order=date.desc,created_at.desc').catch(() => null),
    // Perfis/turmas dos professores (coordenação vê todos; professor, o dele).
    restAll('profiles', '?select=*&order=name').catch(() => []),
    restAll('teacher_classes', '?select=*').catch(() => []),
    // Portal dos pais: view só com tópicos enviados (sem detalhe escrito).
    schoolSession ? Promise.resolve([]) : restAll('followups_parent', '?select=*&order=date.desc,created_at.desc').catch(() => null),
    // Rede de Proteção: só ADM/coordenação (RLS). null = migração não rodou.
    isCad ? restAll('protection_referrals', '?select=*&order=created_at.desc').catch(() => null)
          : Promise.resolve([]),
    isCad ? restAll('protection_updates', '?select=*&order=created_at.desc').catch(() => null)
          : Promise.resolve([]),
    // Fotos do Conselho: só ADM/coordenação (RLS). null = migração fotos não rodou.
    isCad ? restAll('referral_attachments', '?select=*&order=created_at').catch(() => null)
          : Promise.resolve([]),
    // Acompanhamento pedagógico: só coordenação/ADM. null = migração 27/12 não rodou.
    isAdm ? restAll('pedagogical_followups', '?select=*&order=date.desc,created_at.desc').catch(() => null)
          : Promise.resolve([]),
    // Recados aos professores + vistos. null = migração 27/12 não rodou.
    schoolSession ? restAll('teacher_notices', '?select=*&order=created_at.desc').catch(() => null)
          : Promise.resolve([]),
    schoolSession ? restAll('teacher_notice_reads', '?select=*&order=read_at.desc').catch(() => null)
          : Promise.resolve([]),
    // Justificativa coletiva: só coordenação/ADM lê (RLS). null = migração não rodou.
    schoolSession && isCad ? restAll('collective_justifications', '?select=*&order=created_at.desc').catch(() => null)
          : Promise.resolve([]),
    // Contatos adicionais: escola lê a tabela (RLS); responsável lê a
    // view só dos filhos e só ADICIONA via RPC. null = migração 27b não rodou.
    schoolSession ? restAll('student_contacts', '?select=*&order=created_at').catch(() => null)
          : restAll('student_contacts_guardian', '?select=*&order=created_at').catch(() => null),
    // Notificações / Mediações da coordenação ao professor (só tópicos). null = sem migração.
    schoolSession ? restAll('pedagogical_teacher_notices', '?select=*&order=created_at.desc').catch(() => null)
          : Promise.resolve([]),
    // Busca ativa (conversa/retorno): coordenação/ADM lê a tabela
    // completa; professor lê a view só dele e sem a observação do
    // retorno; responsável não lê nada. null = migração não rodou.
    !schoolSession ? Promise.resolve([])
      : isAdm ? restAll('active_search_records', '?select=*&order=date.desc,created_at.desc').catch(() => null)
      : restAll('active_search_teacher', '?select=*&order=date.desc,created_at.desc').catch(() => null),
    // Encaminhado ao Conselho presente hoje (alerta da rede).
    isCad ? restAll('protection_present_today', '?select=*').catch(() => null)
          : Promise.resolve([]),
    // Recados para a turma: professor lê os dele, coordenação todos.
    // null = migração atualizar-recados-turma.sql não rodou.
    schoolSession ? restAll('class_notices', '?select=*&order=created_at.desc').catch(() => null)
          : Promise.resolve([]),
    // Portal dos pais: view só com recados aprovados das turmas dos filhos.
    schoolSession ? Promise.resolve([])
          : restAll('class_notices_parent', '?select=*&order=created_at.desc').catch(() => null),
    // Auditoria do relatório do Conselho: só coordenação/ADM lê.
    isCad ? restAll('protection_referral_audit', '?select=*&order=created_at.desc').catch(() => null)
          : Promise.resolve([]),
    // Log de acessos + ciência LGPD: só coordenação/ADM lê todos (RLS).
    isAdm ? restAll('access_log', '?select=*&order=created_at.desc').catch(() => null)
          : Promise.resolve([]),
    isAdm ? restAll('lgpd_acknowledgements', '?select=*&order=acknowledged_at.desc').catch(() => null)
          : Promise.resolve([]),
    // Atrasados/Corredor: só coordenação/ADM (RLS). null = migração 27c não rodou.
    isAdm ? restAll('school_occurrences', '?select=*&order=date.desc,created_at.desc').catch(() => null)
          : Promise.resolve([]),
    // Responsável chamado/compareceu: coordenação/ADM/secretaria e o
    // próprio responsável (só os filhos). null = migração 27c não rodou.
    (isCadastroRole() || !schoolSession)
      ? restAll('guardian_visits', '?select=*&order=created_at.desc').catch(() => null)
      : Promise.resolve([]),
    // Multi-papel: cargos do usuário (e de todos, p/ coordenação).
    schoolSession ? restAll('user_roles', '?select=*').catch(() => null)
      : Promise.resolve([]),
    // Conversa com o responsável (coordenação/ADM/secretaria; o
    // responsável lê só a do filho). null = migração 27d não rodou.
    (isCadastroRole() || !schoolSession)
      ? restAll('guardian_conversations', '?select=*&order=created_at.desc').catch(() => null)
      : Promise.resolve([]),
    schoolSession ? restAll('teacher_mediations', '?select=*&order=date.desc,created_at.desc').catch(() => null) : Promise.resolve([]),
    schoolSession ? restAll('schedule_entries', '?select=*&order=weekday,time_start').catch(() => null) : Promise.resolve([]),
    schoolSession ? restAll('teacher_absences', '?select=*&order=date.desc').catch(() => null) : Promise.resolve([]),
    schoolSession ? restAll('school_documents', '?select=*&order=created_at.desc').catch(() => null) : Promise.resolve([]),
    schoolSession ? restAll('internal_messages', '?select=*&order=created_at.desc').catch(() => null) : Promise.resolve([]),
    schoolSession ? restAll('leadership_meetings', '?select=*&order=date.desc').catch(() => null) : Promise.resolve([]),
    schoolSession ? restAll('safe_exits', '?select=*&order=date.desc,created_at.desc').catch(() => null) : Promise.resolve([]),
    schoolSession ? restAll('contact_attempts', '?select=*&order=created_at.desc').catch(() => null) : Promise.resolve([]),
    schoolSession ? restAll('message_templates', '?select=*').catch(() => null) : Promise.resolve([]),
    schoolSession ? restAll('response_tokens', '?select=*&order=created_at.desc').catch(() => null) : Promise.resolve([]),
    // Diretório seguro p/ chat: professor não lê profiles de todos (RLS),
    // então nome/cargo vêm da RPC chat_directory (sem permissões/dados sensíveis).
    schoolSession ? rpc('chat_directory', {}).catch(() => null) : Promise.resolve(null)
  ]);
  classes.sort((a,b)=>b.year-a.year||cmpClass(a,b));
  state = { units, classes, enrollments, attendance, warnings, notices, events, calendar, students, observations, accessLog, specialStudents, followups, pedAlerts, profiles, teacherClasses, parentFollowups, protectionReferrals, protectionUpdates, referralAttachments, pedagogicalFollowups, teacherNotices, teacherNoticeReads, collectiveJustifications, studentContacts, teacherPedNotices, activeSearch, protectionPresent, classNotices, classNoticesParent, protectionAudit, accessLogSchool, lgpdAcks, occurrences, guardianVisits, userRoles, guardianConversations, teacherMediations, scheduleEntries, teacherAbsences, schoolDocuments, internalMessages, leadershipMeetings, safeExits, contactAttempts, messageTemplates, responseTokens, chatDirectory,
            settings: Object.fromEntries(settings.map(s => [s.key, s.value])) };
  if (typeof markSynced === 'function') markSynced();
  const years = [...new Set(classes.map(c => c.year))].sort((a, b) => b - a);
  if (!years.includes(ui.year)) ui.year = years[0] || new Date().getFullYear();
  const yearClasses = classes.filter(c => c.year === ui.year);
  if (!yearClasses.some(c => c.id === ui.classId)) ui.classId = yearClasses[0]?.id || null;
  return state;
}
/* Portal da Proteção Social: carrega SOMENTE os casos encaminhados
   à rede (nunca a escola inteira — RLS/views garantem no banco). */
async function loadProtectionData() {
  // Auditoria 27/12: Rede proteção carrega SÓ encaminhamentos enviados,
  // respostas e anexos do caso. Sem chamada/presentes, sem busca ativa/
  // acompanhamento, sem informativos/calendário/alunos fora do caso.
  const [referrals, updates, caseStudents, settings, attachments] =
    await Promise.all([
      restAll('protection_referrals', '?select=*&order=created_at.desc').catch(() => null),
      restAll('protection_updates', '?select=*&order=created_at.desc').catch(() => null),
      restAll('protection_case_students', '?select=*').catch(() => null),
      rest('settings', '?select=*&key=eq.school_name').catch(() => []),
      restAll('referral_attachments', '?select=*&order=created_at').catch(() => null),
    ]);
  state = { protectionReferrals: referrals, protectionUpdates: updates, referralAttachments: attachments,
    protectionCaseStudents: caseStudents, protectionPresent: [],
    activeSearchProtection: [],
    classes: [], students: [], enrollments: [], attendance: [], warnings: [],
    notices: [], events: [], calendar: [], observations: [], followups: [], classNotices: [], classNoticesParent: [],
    pedAlerts: [], profiles: [], teacherClasses: [], units: null, userRoles: [], guardianConversations: [],
    settings: Object.fromEntries((settings || []).map(x => [x.key, x.value])) };
  if (typeof markSynced === 'function') markSynced();
  return state;
}
const studentById = id => state.students.find(s => s.id === id);
const classById = id => state.classes.find(c => c.id === id);
/* ---------- Unidades (ADM/coordenação trocam; professor fica na dele) ---------- */
const unitById = id => (state?.units || []).find(u => u.id === id);
const effectiveUnitId = () => {
  if (!schoolSession || !Array.isArray(state?.units) || !state.units.length) return '';
  if (isAdmRole()) return ui.unitId || '';
  return profile?.unit_id || '';
};
const classInUnit = c => { const u = effectiveUnitId(); return !u || !c || !c.unit_id || c.unit_id === +u; };
const studentInUnit = sid => classInUnit(studentClass(sid).c);
const unitLabel = c => unitById(c?.unit_id)?.name || '';
const unitOptions = (sel, allLabel) =>
  (allLabel ? `<option value="">${allLabel}</option>` : '') +
  (state?.units || []).filter(u => u.active !== false)
    .map(u => `<option value="${u.id}" ${String(sel ?? '') === String(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`).join('');
// Ordem natural das turmas: 6A, 6B, 7A ... 9A, 9B, 9C (número, depois letra)
const classOrder = c => { const m = String(c?.name || '').match(/(\d+)\s*([A-Za-z]*)/); return m ? (+m[1]) * 100 + (m[2] ? m[2].toUpperCase().charCodeAt(0) : 0) : 99999; };
const isSpecial = c => c?.kind === 'especial';
// Período da turma: matutino / vespertino / noturno (aceita manhã/tarde/noite antigos).
const SHIFTS = ['Matutino', 'Vespertino', 'Noturno', 'Integral'];
const shiftLabel = c => {
  const t = String(c?.shift || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/matut|manha/.test(t)) return 'Matutino';
  if (/vespert|tarde/.test(t)) return 'Vespertino';
  if (/noturn|noite/.test(t)) return 'Noturno';
  if (/integral/.test(t)) return 'Integral';
  return c?.shift || '';
};
const shiftOptions = sel => '<option value="">Sem período definido</option>' + SHIFTS.map(x =>
  `<option value="${x}" ${shiftLabel({ shift: sel }) === x ? 'selected' : ''}>${x}</option>`).join('');
const classLabel = c => c ? (isSpecial(c) ? '⭐ ' : '') + c.name : '';
const classLabelShift = c => c ? classLabel(c) + (shiftLabel(c) ? ' · ' + shiftLabel(c) : '') : '';
/* Filtro GLOBAL de turno: escolhido no topo do Painel, vale para o
   programa inteiro (chamada, corredor, atrasados, notificações/mediações,
   portal...) e fica salvo no aparelho. 'Todos os turnos' = gestão. */
const inGlobalShift = c => !ui.shiftFilter || !c || shiftLabel(c) === ui.shiftFilter;
const studentInGlobalShift = sid => inGlobalShift(studentClass(sid).c);
const setGlobalShift = v => { ui.shiftFilter = v || '';
  localStorage.setItem('ba_shift_filter', ui.shiftFilter); };
const setGlobalDate = v => { ui.date = v || todayISO();
  localStorage.setItem('ba_date_filter', ui.date); };
// Regulares primeiro (6A, 6B, 9A...), especiais ⭐ depois, por nome.
const cmpClass = (a, b) => (isSpecial(a) ? 1 : 0) - (isSpecial(b) ? 1 : 0)
  || classOrder(a) - classOrder(b)
  || String(a?.name || '').localeCompare(String(b?.name || ''));
const sortClasses = arr => [...arr].sort(cmpClass);
// Série da turma (7A -> 7) para o menu sanduíche de turmas.
const classSeries = c => { const m = String(c?.name || '').match(/^(\d+)/);
  return m ? m[1] : (isSpecial(c) ? '⭐' : String(c?.name || '?')); };
// Menu sanduíche de turmas: clica na série (7) e abre 7A, 7B, 7C...
// attr = atributo dos botões (ex.: data-pick-class); sel = turma atual.
function classPickerHtml(classes, sel, attr, allLabel) {
  const groups = new Map();
  sortClasses(classes).forEach(c => {
    const k = classSeries(c);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  });
  const selCls = classes.find(c => String(c.id) === String(sel));
  return `<details class="class-picker"><summary>☰ Série / Turma: <b>${esc(selCls ? classLabel(selCls) : (allLabel || 'escolher'))}</b>${ui.shiftFilter ? ' <span class="muted">· ' + esc(ui.shiftFilter) + '</span>' : ''}</summary>
    <div class="class-picker-body">
    ${allLabel ? `<button type="button" class="secondary" ${attr}="">${esc(allLabel)}</button>` : ''}
    ${[...groups.entries()].map(([serie, list]) => `<details class="class-series" ${selCls && classSeries(selCls) === serie ? 'open' : ''}>
      <summary><b>${esc(serie)}</b> <span class="muted">${list.map(c => esc(c.name)).join(' · ')}</span></summary>
      <div class="chips">${list.map(c =>
        `<button type="button" class="chip ${String(c.id) === String(sel) ? 'on' : ''}" ${attr}="${c.id}">${esc(classLabel(c))}</button>`).join('')}</div>
      </details>`).join('') || '<p class="muted">Nenhuma turma neste período.</p>'}
    </div></details>`;
}
const bindClassPicker = (root, attr, fn) =>
  root.querySelectorAll('[' + attr + ']').forEach(b =>
    b.onclick = () => fn(b.getAttribute(attr)));
function studentClass(studentId) {
  const e = state.enrollments.find(x => x.student_id === studentId && x.year === ui.year)
    || state.enrollments.find(x => x.student_id === studentId);
  return e ? { c: classById(e.class_id), call: e.call_number ?? 999, situation: e.situation || 'cursando' } : { c: null, call: 999, situation: 'cursando' };
}
// Agrupa por turma (ordem da turma) e, dentro dela, pelo nº de chamada
const byClassThenCall = (getStudent, getClass) => (a, b) => {
  const ca = getClass ? getClass(a) : studentClass(getStudent(a).id).c;
  const cb = getClass ? getClass(b) : studentClass(getStudent(b).id).c;
  const callA = getClass ? studentClass(getStudent(a).id).call : studentClass(getStudent(a).id).call;
  const callB = studentClass(getStudent(b).id).call;
  return cmpClass(ca, cb) || callA - callB || getStudent(a).name.localeCompare(getStudent(b).name);
};
// Transferido: aparece na lista (cinza + selo), mas NÃO tem opção de
// marcar falta — nem na chamada, nem clicando no nome.
const isTransferredSituation = sit => /transferid/i.test(String(sit || ''));
const studentSituation = sid => studentClass(sid).situation || 'cursando';
const isTransferredStudent = sid => isTransferredSituation(studentSituation(sid));
function classStudents(classId) {
  const cls = classById(classId);
  if (isSpecial(cls)) {
    // Turma especial: alunos de várias salas; nº e turma mostrados são os
    // da turma de origem. A matrícula regular não muda.
    return (state.specialStudents || [])
      .filter(sc => sc.class_id === classId)
      .map(sc => {
        const origin = studentClass(sc.student_id);
        return { ...studentById(sc.student_id), call_number: origin.call === 999 ? null : origin.call,
                 originClass: origin.c, originCall: origin.call, specialId: sc.id, situation: origin.situation };
      })
      .filter(s => s.id)
      .sort((a, b) => cmpClass(a.originClass, b.originClass)
        || (a.call_number ?? 999) - (b.call_number ?? 999) || a.name.localeCompare(b.name));
  }
  return state.enrollments.filter(e => e.class_id === classId)
    .map(e => ({ ...studentById(e.student_id), call_number: e.call_number, enrollmentId: e.id, situation: e.situation }))
    .filter(s => s.id)
    .sort((a, b) => (a.call_number ?? 999) - (b.call_number ?? 999) || a.name.localeCompare(b.name));
}
// Salva presença/falta por aluno+turma+dia (falta na eletiva não apaga a
// da turma regular). Antes da migração, cai no conflito antigo.
async function saveAttendance(sid, cid, status) {
  if (status === 'falta' && isTransferredStudent(sid))
    throw new Error('Aluno transferido: não se marca falta.');
  const row = { student_id: sid, class_id: cid, date: ui.date, status,
    recorded_by: profile.name || profile.email, updated_at: new Date().toISOString() };
  try { await upsert('attendance', [row], 'student_id,class_id,date'); }
  catch { await upsert('attendance', [row], 'student_id,date'); }
}
const absencesOf = sid => state.attendance.filter(a => a.student_id === sid && a.status === 'falta');
/* Frequência escolar por QUANTIDADE DE AULAS (calendar_events.lessons).
   Regra (mostrada na tela): total = soma das aulas dos dias letivos do
   calendário no período (feriado/recesso não contam; dia letivo sem
   quantidade informada = 5 aulas; vários eventos no mesmo dia valem a
   maior quantidade, para não contar duas vezes). Falta num dia desconta
   as aulas daquele dia. Sem calendário no período, contam os dias com
   chamada da turma (5 aulas por dia). Só faltas da turma regular entram. */
function frequencyOf(sid, from, to) {
  from = from || (ui.year + '-01-01'); to = to || todayISO();
  const reg = studentClass(sid).c;
  const inRange = d => d >= from && d <= to;
  const abs = absencesOf(sid).filter(a => inRange(a.date) && (!reg || a.class_id === reg.id));
  const perDay = new Map();
  (state.calendar || []).forEach(c => {
    if (!inRange(c.date) || c.type === 'feriado' || c.type === 'recesso') return;
    const dow = new Date(c.date + 'T12:00:00').getDay(); if (dow === 0 || dow === 6) return;
    if (c.class_id && reg && c.class_id !== reg.id) return;
    const n = c.lessons == null ? 5 : Math.max(0, +c.lessons || 0);
    perDay.set(c.date, Math.max(perDay.get(c.date) || 0, n));
  });
  if (!perDay.size && reg)
    state.attendance.filter(a => a.class_id === reg.id && inRange(a.date))
      .forEach(a => perDay.set(a.date, 5));
  abs.forEach(a => { if (!perDay.has(a.date)) perDay.set(a.date, 5); });
  const total = [...perDay.values()].reduce((x, y) => x + y, 0);
  const missed = abs.reduce((x, a) => x + (perDay.get(a.date) || 5), 0);
  const present = Math.max(0, total - missed);
  return { total, missed, present, absDays: abs.length,
           pct: total ? (100 * present / total) : null };
}
const freqLine = (sid, from, to) => {
  const f = frequencyOf(sid, from, to);
  return f.total
    ? `Frequência: <b>${f.pct.toFixed(1)}%</b> (${f.present} de ${f.total} aulas · ${f.missed} aula(s) faltada(s) em ${f.absDays} dia(s))`
    : 'Frequência: sem aulas registradas no calendário do período.';
};
const FREQ_RULE = 'Regra da frequência: soma as aulas dos dias letivos do calendário (feriado/recesso não contam; dia sem quantidade de aulas informada conta 5 aulas) e a falta desconta as aulas daquele dia.';
// Aulas de um dia para o aluno (calendário da turma/todas; sem quantidade = 5).
function lessonsOnDate(sid, date) {
  const reg = studentClass(sid).c;
  let n = null;
  (state.calendar || []).forEach(c => {
    if (c.date !== date || c.type === 'feriado' || c.type === 'recesso') return;
    if (c.class_id && reg && c.class_id !== reg.id) return;
    n = Math.max(n || 0, c.lessons == null ? 5 : Math.max(0, +c.lessons || 0));
  });
  return n == null ? 5 : n;
}
// Aviso legal do alerta de faltas (portal dos pais, WhatsApp e impressão).
// Base: ECA art. 55 (pais/responsáveis: matrícula e frequência), ECA art. 56
// (escola comunica ao Conselho Tutelar faltas injustificadas e evasão) e
// LDB 9.394/96 (frequência mínima de 75% para aprovação).
const PORTAL_PAIS_URL = 'https://SEU-SITE.example.org';
// Rodapé dos recados ao responsável (WhatsApp/copiar): link clicável do portal.
function withPortalLink(text) {
  if (!text) return text;
  let out = text.replace(/\n*[^\n]*Portal do Responsável: https:\/\/\S+/g, '');
  if (!out.includes(BRAND_FULL)) out += brandSignature();
  return out;
}
// Frequência do MÊS até a data do envio: sábado e domingo NÃO contam;
// feriado/recesso do calendário também não. Dia letivo sem quantidade
// de aulas informada = 5 aulas (mesma regra da frequência geral).
function monthFrequency(sid, refDate) {
  const ref = refDate || todayISO();
  const [y, m] = ref.split('-').map(Number);
  const reg = studentClass(sid).c;
  const absDates = new Set(absencesOf(sid)
    .filter(a => (!reg || a.class_id === reg.id)).map(a => a.date));
  let total = 0, missed = 0, absDays = 0, schoolDays = 0;
  for (let d = 1; d <= +ref.slice(8, 10); d++) {
    const dt = new Date(y, m - 1, d);
    const dow = dt.getDay();
    if (dow === 0 || dow === 6) continue; // sábado/domingo fora
    const iso = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    const cal = (state.calendar || []).filter(c => c.date === iso &&
      (!c.class_id || !reg || c.class_id === reg.id));
    if (cal.some(c => c.type === 'feriado' || c.type === 'recesso')) continue;
    let lessons = 5;
    cal.forEach(c => { if (c.lessons != null) lessons = Math.max(lessons === 5 && !cal.some(x => x.lessons != null && x !== c) ? 0 : lessons, +c.lessons || 0); });
    schoolDays++; total += lessons;
    if (absDates.has(iso)) { absDays++; missed += lessons; }
  }
  const present = Math.max(0, total - missed);
  return { total, missed, present, absDays, schoolDays,
           pct: total ? 100 * present / total : null, ref };
}
const monthNamePT = ref => new Date(+ref.slice(0, 4), +ref.slice(5, 7) - 1, 1)
  .toLocaleDateString('pt-BR', { month: 'long' });
// Bilhete curto e cirúrgico do alerta de faltas (mês até hoje, sem fds).
function shortAbsenceNote(s) {
  const f = monthFrequency(s.id);
  const cls = studentClass(s.id).c;
  return `ALERTA DE FALTAS — ${s.name}${cls ? ' (' + classLabel(cls) + ')' : ''}: ` +
    `${f.absDays} falta(s) em ${monthNamePT(f.ref)} até ${fmtDate(f.ref)} · ` +
    `frequência do mês: ${f.pct == null ? '—' : f.pct.toFixed(1) + '%'} ` +
    `(${f.present} de ${f.total} aulas; sábado e domingo não contam). ` +
    'Mínimo para aprovação: 75% (LDB). Justifique no portal do responsável ' +
    'e procure a escola. Faltas injustificadas persistentes são comunicadas ' +
    'ao Conselho Tutelar (ECA, arts. 55 e 56).';
}
function legalAbsenceText(s, from, to) {
  const f = frequencyOf(s.id, from, to);
  const pct = f.pct == null ? '' : ` Frequência atual no período: ${f.pct.toFixed(1)}%.`;
  const mf = monthFrequency(s.id);
  return `ALERTA DE FALTAS — ${s.name}: ${f.absDays} dia(s) de falta e ${f.missed} aula(s) perdida(s) no período.${pct} ` +
    `Neste mês (${monthNamePT(mf.ref)}, até ${fmtDate(mf.ref)}, sem sábado/domingo): ${mf.absDays} falta(s), frequência ${mf.pct == null ? '—' : mf.pct.toFixed(1) + '%'} (${mf.present} de ${mf.total} aulas). ` +
    'Lembramos que é responsabilidade dos pais/responsáveis matricular o aluno e acompanhar sua frequência escolar (ECA, art. 55). ' +
    'A frequência mínima para aprovação é de 75% das aulas (LDB nº 9.394/96); se as faltas continuarem, o aluno poderá reprovar por infrequência. ' +
    'Persistindo faltas injustificadas, a escola deve comunicar o Conselho Tutelar (ECA, art. 56), que poderá ser acionado/denunciado para acompanhar o caso. ' +
    'Pedimos que justifique as faltas no portal do responsável e procure a escola para conversarmos. Obrigado!';
}
function guardianStatus(studentId, refType, refId, refDate) {
  const evs = state.events.filter(e => e.student_id === studentId && e.ref_type === refType &&
    (refId ? e.ref_id === refId : e.ref_date === refDate));
  const just = evs.find(e => e.kind === 'justificativa');
  if (just) return { label: (just.source === 'escola' ? 'Justificada pela escola/coordenação: ' : 'Justificou: ') + (just.reason || just.message || ''), cls: 'ok' };
  if (evs.some(e => e.kind === 'ciente')) return { label: 'Responsável ciente', cls: 'ok' };
  if (evs.some(e => e.kind === 'visualizou')) return { label: 'Visualizou — está ciente', cls: 'info' };
  return { label: 'Sem retorno ainda', cls: '' };
}

/* ---------- Justificativas de falta (dentro do aluno) ---------- */
const justificationForAbsence = a => state.events.find(e => e.student_id === a.student_id &&
  e.kind === 'justificativa' && e.ref_type === 'falta' && (e.ref_id === a.id || e.ref_date === a.date));
const justificationsOf = sid => state.events
  .filter(e => e.student_id === sid && e.kind === 'justificativa')
  .sort((a, b) => String(b.ref_date || b.created_at).localeCompare(String(a.ref_date || a.created_at)));
function justificationHtml(ev) {
  if (!ev) return '<span class="muted">Sem justificativa do responsável ainda.</span>';
  const escola = ev.source === 'escola' || ev.collective_id;
  return `<b>Justificativa${escola ? ' da escola/coordenação (coletiva)' : ''}:</b> ${esc(ev.reason || '—')}${ev.message ? ' · ' + esc(ev.message) : ''}
    <br><span class="muted">${escola
      ? 'Registrada pela coordenação' + (ev.created_by_name ? ' (' + esc(ev.created_by_name) + ')' : '') + ' em ' + (fmtDateTime(ev.created_at) || fmtDate(ev.created_at?.slice(0, 10)))
      : 'Enviada pelo responsável em ' + (fmtDateTime(ev.created_at) || fmtDate(ev.created_at?.slice(0, 10)))}</span>
    ${attachmentBtn(ev)}`;
}
// Linha de falta clicável: abre o detalhe da justificativa daquela falta.
function absenceLineHtml(a) {
  const just = justificationForAbsence(a);
  const st = guardianStatus(a.student_id, 'falta', a.id, a.date);
  return `<p><button type="button" class="secondary" data-abs-just="${a.id}">📅 ${fmtDate(a.date)}</button>
    <span class="badge ${st.cls}">${esc(st.label)}</span>
    ${just ? `<br>${justificationHtml(just)}` : '<br><span class="muted">Clique na data para ver o detalhe.</span>'}</p>`;
}
function bindAbsenceJustButtons(root, backFn) {
  (root || document).querySelectorAll('[data-abs-just]').forEach(b =>
    b.onclick = () => justificationDetailModal(+b.dataset.absJust, backFn));
  bindAtestadoButtons(root);
}
function justificationDetailModal(absenceId, backFn) {
  const a = state.attendance.find(x => x.id === absenceId);
  if (!a) return toast('Falta não encontrada.');
  const s = studentById(a.student_id);
  const just = justificationForAbsence(a);
  const evs = state.events.filter(e => e.student_id === a.student_id && e.ref_type === 'falta' &&
    (e.ref_id === a.id || e.ref_date === a.date))
    .sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)));
  modal(`<h3>Falta de ${fmtDate(a.date)} — ${esc(s?.name || '')}</h3>
    <p class="muted">Turma ${esc(classLabel(classById(a.class_id)) || '—')} ·
    Responsável: ${esc(s?.guardian_name || '—')} — <b>${esc(s?.guardian_phone || 'sem telefone')}</b></p>
    <div class="card"><h4>📝 Justificativa ${just && (just.source === 'escola' || just.collective_id) ? 'da escola/coordenação' : 'do responsável'}</h4>
    ${just ? justificationHtml(just) : '<p>Nenhuma justificativa enviada para esta falta ainda.</p>'}</div>
    <h4>Retornos do responsável nesta falta</h4>
    ${evs.map(e => `<p>${fmtDateTime(e.created_at)} — <b>${esc({ justificativa: 'Justificativa', ciente: 'Ciente', visualizou: 'Visualizou' }[e.kind] || e.kind)}</b>
      ${e.reason ? '· ' + esc(e.reason) : ''}${e.message ? ' · ' + esc(e.message) : ''}${attachmentBtn(e)}</p>`).join('')
      || '<p class="muted">Sem retorno ainda.</p>'}
    ${backFn ? '<button id="justBack" class="secondary">← Voltar ao aluno</button>' : ''}`);
  bindAtestadoButtons(document);
  const bb = $('#justBack'); if (bb) bb.onclick = backFn;
}

/* ---------- Telas de acesso ---------- */
function renderSetup() {
  $('#topbar').classList.add('hidden');
  $('#app').innerHTML = `
  <div class="card">
    <h2>Configurar o banco de dados</h2>
    <p>Esta é a primeira abertura neste aparelho. Cole os dados do seu projeto Supabase
    (no Supabase: <b>Project Settings → API</b>). Fica salvo só neste aparelho.</p>
    <label>URL do projeto</label>
    <input id="cfgUrl" placeholder="https://abcdefgh.supabase.co" value="${esc(CFG.url)}">
    <label>Chave anon public</label>
    <input id="cfgAnon" placeholder="eyJ..." value="${esc(CFG.anon)}">
    <button id="cfgSave">Salvar e continuar</button>
    <p class="muted">Nunca cole aqui a chave <b>service_role</b>. Só a <b>anon public</b>.</p>
  </div>`;
  $('#cfgSave').onclick = () => {
    const url = $('#cfgUrl').value.trim().replace(/\/$/, '');
    const anon = $('#cfgAnon').value.trim();
    if (!url.startsWith('https://') || !anon) return toast('Preencha URL e chave anon.');
    localStorage.setItem('ba_config', JSON.stringify({ url, anon }));
    CFG = getConfig(); render();
  };
}

function renderAccess() {
  $('#topbar').classList.remove('hidden');
  $('#app').innerHTML = `
  <div class="card center">
    ${brandLogoHtml()}
    <p class="muted">Faltas, notificações/mediações e informativos — família, escola e rede de proteção no mesmo banco, em tempo real.</p>
    <button class="big-choice" id="goGuardian">👨‍👩‍👧 Sou responsável</button>
    <button class="big-choice secondary" id="goSchool">🏫 Sou da escola</button>
    <button class="big-choice secondary" id="goProtecao">🛡 Sou da Rede proteção</button>
    <p class="muted"><a href="#" id="goSetup">Configurar banco de dados</a></p>
    ${brandFooterHtml()}
  </div>`;
  setupHamburger([['Início', '__home', true], ['Sou responsável', '__guardian', false], ['Sou da escola', '__school', false], ['Sou da Rede proteção', '__protecao', false]]);
  $('#goGuardian').onclick = renderGuardianLogin;
  $('#goSchool').onclick = () => renderSchoolLogin();
  $('#goProtecao').onclick = () => renderSchoolLogin('protecao');
  $('#goSetup').onclick = e => { e.preventDefault(); renderSetup(); };
}

function renderGuardianLogin() {
  $('#app').innerHTML = `
  <div class="card">
    ${brandLogoHtml('brand-logo-sm')}
    <h2>Portal do responsável</h2>
    <p class="muted">Login é o seu CPF. Na primeira vez, a senha inicial é <b>123456</b> — aí o app pede para você criar uma senha própria. Depois, entra com CPF + sua senha e fica conectado neste aparelho.</p>
    <label>Login — CPF do responsável</label>
    <input id="gCpf" inputmode="numeric" autocomplete="username" placeholder="000.000.000-00">
    <label>Senha (primeira vez: 123456)</label>
    <input id="gPass" type="password" inputmode="numeric" autocomplete="current-password" placeholder="123456">
    <button id="gLogin" style="width:100%">Entrar</button>
    <p><a href="#" id="gBack">← Voltar</a></p>
  </div>`;
  $('#gBack').onclick = e => { e.preventDefault(); renderAccess(); };
  const doLogin = async () => {
    try {
      let r = await rpc('guardian_login_cpf', { p_cpf: $('#gCpf').value.trim(), p_password: $('#gPass').value.trim() });
      // Banco ainda na versão antiga (senha inicial = CPF): se o pai digitou
      // 123456, tenta de novo com o CPF para o portal abrir do mesmo jeito.
      if (!r.ok && $('#gPass').value.trim() === '123456' && /senha inicial/i.test(r.error || '')) {
        r = await rpc('guardian_login_cpf', { p_cpf: $('#gCpf').value.trim(), p_password: digits($('#gCpf').value) });
      }
      if (!r.ok) return toast(r.error);
      guardianToken = r.token; localStorage.setItem('ba_guardian_token', r.token);
      localStorage.setItem('ba_guardian_cpf', digits($('#gCpf').value));
      if (r.needs_new_password) return renderGuardianNewPassword();
      await enterGuardian();
    } catch (e) { toast(e.message); }
  };
  $('#gLogin').onclick = doLogin;
  $('#gPass').onkeydown = e => { if (e.key === 'Enter') doLogin(); };
}

function renderGuardianNewPassword() {
  $('#app').innerHTML = `
  <div class="card">
    <h2>Crie sua senha</h2>
    <p class="muted">Você entrou com a senha inicial. Agora crie uma senha só sua (mínimo 6 caracteres). Nas próximas vezes, entre com CPF + essa senha.</p>
    <label>Nova senha</label>
    <input id="gNew1" type="password" autocomplete="new-password">
    <label>Repita a nova senha</label>
    <input id="gNew2" type="password" autocomplete="new-password">
    <button id="gSavePass" style="width:100%">Salvar senha e entrar</button>
  </div>`;
  $('#gSavePass').onclick = async () => {
    if ($('#gNew1').value !== $('#gNew2').value) return toast('As senhas não conferem.');
    try {
      const r = await rpc('guardian_set_password', { p_new_password: $('#gNew1').value });
      if (!r.ok) return toast(r.error);
      toast('Senha criada. Bem-vindo(a)!');
      await enterGuardian();
    } catch (e) { toast(e.message); }
  };
}

function renderSchoolLogin(mode) {
  const protecaoMode = mode === 'protecao';
  $('#app').innerHTML = `
  <div class="card">
    ${brandLogoHtml('brand-logo-sm')}
    <h2>${protecaoMode ? '🛡 Portal da Rede de Proteção' : 'Acesso da escola'}</h2>
    <p class="muted">${protecaoMode
      ? 'Conselho Tutelar / rede de proteção: a coordenação te mandou um <b>código de acesso</b> (ex.: K7P-2QX). Digite seu <b>e-mail</b>, crie <b>sua senha</b> e digite o <b>código</b> — você já entra, sem confirmação por e-mail. Você vê <b>somente os casos encaminhados</b> pela escola.'
      : 'Foi <b>convidado(a)</b> pela escola? A coordenação te mandou um <b>código de acesso</b> (ex.: K7P-2QX). Digite seu <b>e-mail</b>, crie <b>sua senha</b> e digite o <b>código</b> — você já entra com seu papel e turmas, sem confirmação por e-mail.'}</p>
    <p class="muted">🔒 ${esc(LGPD_TEXT)}</p>
    <label>E-mail</label>
    <input id="sEmail" type="email" autocomplete="username" placeholder="seu@email.com">
    <label>Senha</label>
    <input id="sPass" type="password" autocomplete="current-password"
      placeholder="Já tem senha? Digite. Primeira vez? Crie uma (mín. 6)">
    <label>Código de acesso <span class="muted">(só na primeira vez, ou quando a coordenação gerar um novo)</span></label>
    <input id="sCode" autocomplete="one-time-code" autocapitalize="characters"
      placeholder="Ex.: K7P-2QX" maxlength="12" style="text-transform:uppercase">
    <button id="sCodeGo" style="width:100%">🎉 Entrar com código e criar senha</button>
    <button id="sLogin" class="secondary" style="width:100%">Já tenho senha — entrar</button>
    <p class="muted">Esqueceu a senha? Peça um <b>código novo</b> à coordenação: ela gera na hora
    em Usuários e te manda a mensagem pronta. Aí é só digitar e-mail, criar a senha nova e o código aqui.</p>
    ${protecaoMode ? '<p class="muted">Sem convite da coordenação/ADM, o acesso não é liberado.</p>' : `<hr>
    <details><summary><b>Primeira conta da escola (ADM)</b></summary>
    <label>Seu nome</label>
    <input id="sName" placeholder="Nome completo">
    <button id="sSignup" class="secondary" style="width:100%">Criar a primeira conta (ADM) com e-mail e senha acima</button>
    <p class="muted">Só para a <b>primeira</b> conta da escola, que vira ADM. Quem foi convidado
    <b>não</b> cria conta aqui: entra com o código de acesso que a coordenação mandou.</p>
    </details>`}
    <p><a href="#" id="sBack">← Voltar</a></p>
  </div>`;
  $('#sBack').onclick = e => { e.preventDefault(); renderAccess(); };
  $('#sCodeGo').onclick = () => withAuth($('#sCodeGo'), async () => {
    const email = $('#sEmail').value.trim().toLowerCase();
    const pass = $('#sPass').value;
    const code = $('#sCode').value.trim().toUpperCase();
    if (!email.includes('@')) return toast('Digite o e-mail do convite.');
    if (pass.length < 6) return toast('Crie uma senha com pelo menos 6 caracteres (campo Senha, logo abaixo do e-mail).');
    if (code.replace(/[^A-Z0-9]/g, '').length < 6)
      return toast('Digite o código de acesso que a coordenação mandou (ex.: K7P-2QX).');
    let r;
    try { r = await rpc('redeem_invite_access_code',
      { p_email: email, p_code: code, p_password: pass }); }
    catch (e) {
      return toast(/function|schema cache|404/i.test(e.message)
        ? 'Falta ativar o código de acesso no banco: peça à coordenação/ADM para rodar o SQL atualizar-2026-12-27e.sql no Supabase.'
        : dbErrorPT(e));
    }
    if (!r?.ok) return toast(r?.error || 'E-mail ou código não conferem.');
    localStorage.removeItem('ba_must_change_' + email);
    await schoolSignIn(email, pass);
    toast('Bem-vindo(a)! Acesso liberado com sua senha. 🎉');
    await enterSchool();
  });
  $('#sLogin').onclick = () => withAuth($('#sLogin'), async () => {
    const email = $('#sEmail').value.trim().toLowerCase(), pass = $('#sPass').value;
    if (!email.includes('@') || !pass) return toast('Digite e-mail e senha.');
    try { await schoolSignIn(email, pass); await enterSchool(); return; }
    catch (e) {
      const a = authErrorPT(e);
      if (a.rate) throw e;
      return toast(a.msg + ' Primeira vez? Digite também o código de acesso da coordenação e toque em "Entrar com código e criar senha".');
    }
  });
  const sSignupBtn = $('#sSignup');
  if (sSignupBtn) sSignupBtn.onclick = () => withAuth(sSignupBtn, async () => {
    const email = $('#sEmail').value.trim(), pass = $('#sPass').value, name = $('#sName').value.trim();
    if (!email || pass.length < 6) return toast('Preencha e-mail e senha (mín. 6).');
    try {
      const r = await schoolSignUp(email, pass);
      if (!r.access_token) { toast('Conta criada, mas sem sessão: se já existe ADM, peça seu código de acesso à coordenação e entre pelo código.'); return; }
      schoolSession = r; localStorage.setItem('ba_school', JSON.stringify(r));
      const claim = await rpc('claim_first_admin', { p_name: name });
      if (claim.ok) toast('Você é o ADM principal.');
      await enterSchool(name);
    } catch (e) { throw e; }
  });
}

async function enterSchool(nameIfNew) {
  await loadProfile();
  // Convite por e-mail: resgata papel(is) + turmas. Roda sempre que
  // houver convite pendente para este e-mail (inclusive para ganhar
  // um segundo cargo no mesmo e-mail); sem convite, não faz nada.
  try {
    const claim = await rpc('claim_invite', {});
    if (claim?.ok) await loadProfile();
  } catch {}
  if (profile && profile.active === false) {
    $('#topbar').classList.add('hidden');
    $('#app').innerHTML = `<div class="card"><h2>Acesso desativado</h2>
      <p>Sua conta foi <b>desativada</b> pela coordenação/ADM. Fale com a coordenação
      para reativar. Seu e-mail: <b>${esc(profile.email || schoolSession.user.email)}</b></p>
      <button onclick="logout()">Sair</button></div>`;
    return;
  }
  if (!profile) {
    // Conta existe mas sem perfil: tenta virar primeiro ADM; senão aguarda liberação.
    const claim = await rpc('claim_first_admin', { p_name: nameIfNew || '' });
    if (claim.ok) await loadProfile();
    else { await rpc('register_profile', { p_name: nameIfNew || '' }); await loadProfile(); }
  }
  if (!profile) {
    $('#topbar').classList.add('hidden');
    $('#app').innerHTML = `<div class="card"><h2>Aguardando liberação</h2>
      <p>Sua conta foi criada, mas o ADM ainda precisa liberar seu acesso (papel e turmas).
      Avise a coordenação. Seu e-mail: <b>${esc(schoolSession.user.email)}</b></p>
      <button onclick="logout()">Sair</button></div>`;
    return;
  }
  // Senha só troca no 1º acesso/reset solicitado (flag do banco).
  // Flag local antiga não pode pedir troca a cada entrada.
  if (!profile.must_change_password)
    localStorage.removeItem('ba_must_change_' + String(profile.email || '').toLowerCase());
  if (profile.must_change_password) {
    return renderChangePassword();
  }
  if (!(await lgpdGate())) return; // tela de ciência LGPD (1º acesso)
  if (isProtecao()) {
    await loadProtectionData();
    renderProtection(); startSync();
    return;
  }
  await loadData();
  renderSchool(); startSync();
  // Notificação da coordenação: ao entrar, o professor vê a
  // devolutiva completa (parte pública) e a CIÊNCIA é automática.
  if (profile.role === 'professor' && Array.isArray(state.teacherPedNotices)) {
    const pend = state.teacherPedNotices.filter(n => !n.teacher_ack_at);
    if (pend.length) {
      let ackAt = new Date().toISOString();
      try { await rpc('teacher_ack_pedagogical', {}); } catch {}
      pend.forEach(n => { n.teacher_ack_at = ackAt; });
      modal(`<h3>🔔 Notificação da coordenação (${pend.length})</h3>
        <p class="muted">Aviso formal de acompanhamento pedagógico. Ao entrar no app,
        sua <b>ciência foi registrada automaticamente</b> em ${fmtDateTime(ackAt)}.</p>
        ${pend.map(n => `<div class="rede-update">${signalBadge(n.signal)}
          <b>${fmtDate(n.date)}</b> — ${esc(n.topics || 'Acompanhamento pedagógico')}
          ${pedPublicHtml(n)}
          <br><span class="muted">enviado por ${esc(n.author_name || 'coordenação')}${n.sent_teacher_at ? ' em ' + fmtDateTime(n.sent_teacher_at) : ''}</span></div>`).join('')}
        <p class="muted">${SIGNAL_LEGEND}</p>`);
    }
  }
}

/* Trocar senha temporária (legado) por uma senha própria. */
function renderChangePassword() {
  $('#topbar').classList.add('hidden');
  $('#app').innerHTML = `
  <div class="card">
    <h2>Crie sua senha própria</h2>
    <p class="muted">Você entrou com uma senha temporária (ou ela foi redefinida pela coordenação).
    Crie agora uma senha só sua, com pelo menos 6 caracteres. Nas próximas vezes, entre com
    <b>${esc(profile?.email || 'seu e-mail')}</b> + essa senha.</p>
    <label>Nova senha</label>
    <input id="cpNew1" type="password" autocomplete="new-password">
    <label>Repita a nova senha</label>
    <input id="cpNew2" type="password" autocomplete="new-password">
    <button id="cpSave" style="width:100%">Salvar senha e entrar</button>
    <p><a href="#" id="cpOut">Sair</a></p>
  </div>`;
  $('#cpOut').onclick = e => { e.preventDefault(); logout(); };
  $('#cpSave').onclick = () => withAuth($('#cpSave'), async () => {
    const p1 = $('#cpNew1').value, p2 = $('#cpNew2').value;
    if (p1.length < 6) return toast('A senha precisa ter pelo menos 6 caracteres.');
    if (p1 === '123456') return toast('Escolha uma senha diferente da padrão 123456.');
    if (p1 !== p2) return toast('As senhas não conferem.');
    try {
      await api('/auth/v1/user', { method: 'PUT', body: { password: p1 } });
      try { await rpc('clear_must_change_password', {}); } catch {}
      try { await patch('profiles', '?id=eq.' + profile.id,
        { must_change_password: false, password_reset_requested_at: null }); } catch {}
      localStorage.removeItem('ba_must_change_' + String(profile.email || '').toLowerCase());
      await loadProfile();
      if (profile?.must_change_password)
        return toast('Senha trocada, mas o banco ainda marca troca pendente: rode o SQL novo (CORRIGIR inteiro) uma vez e entre de novo.');
      profile.must_change_password = false;
      toast('Senha criada. Bem-vindo(a)!');
      if (!(await lgpdGate())) return;
      if (isProtecao()) { await loadProtectionData(); renderProtection(); }
      else { await loadData(); renderSchool(); }
      startSync();
    } catch (e) { throw e; }
  });
}

/* Ciência LGPD + log de acessos (quem, quando, papel).
   Pré-migração: guarda a ciência no aparelho e não trava o app. */
let accessLogged = false;
async function lgpdGate() {
  const localKey = 'ba_lgpd_' + LGPD_VERSION + '_' + profile.id;
  let acked = !!localStorage.getItem(localKey);
  try {
    const rows = await rest('lgpd_acknowledgements',
      '?select=id&profile_id=eq.' + profile.id + '&text_version=eq.' + LGPD_VERSION);
    acked = acked || rows.length > 0;
  } catch {}
  if (!accessLogged) {
    accessLogged = true;
    try { await rpc('register_access_lgpd', { p_text_version: LGPD_VERSION, p_ack: false }); } catch {}
  }
  if (acked) return true;
  $('#topbar').classList.add('hidden');
  $('#app').innerHTML = `<div class="card"><h2>🔒 Ciência LGPD e proteção de dados</h2>
    <p>${esc(LGPD_TEXT)}</p>
    <p class="muted">${esc(profile.name || profile.email)} · ${roleLabel(profile.role)} ·
    texto versão ${LGPD_VERSION}. Sua ciência fica registrada com data e hora.</p>
    <label class="checkline"><input type="checkbox" id="lgpdCheck">
    Li e estou ciente das regras de proteção de dados.</label>
    <button id="lgpdOk" style="width:100%" disabled>Registrar ciência e entrar</button>
    <p><a href="#" id="lgpdOut">Sair</a></p></div>`;
  $('#lgpdCheck').onchange = e => { $('#lgpdOk').disabled = !e.target.checked; };
  $('#lgpdOut').onclick = e => { e.preventDefault(); logout(); };
  $('#lgpdOk').onclick = async () => {
    try { await rpc('register_access_lgpd', { p_text_version: LGPD_VERSION, p_ack: true }); }
    catch { toast('Ciência guardada neste aparelho. Rode o SQL atualizar-fluxo-secretaria-lgpd.sql para registrar no banco.'); }
    localStorage.setItem(localKey, new Date().toISOString());
    await enterSchool();
  };
  return false;
}
async function enterGuardian() {
  profile = null;
  await loadData();
  if (!state.students.length) {
    $('#app').innerHTML = `<div class="card"><h2>Nenhum aluno vinculado</h2>
      <p>Não encontramos aluno ligado ao seu CPF. Fale com a escola.</p>
      <button onclick="logout()">Sair</button></div>`;
    return;
  }
  ui.childId = state.students[0].id;
  renderGuardian(); startSync();
  registerViews();
}
async function registerViews() {
  // Registra visualização de faltas/notificações/mediações/informativos do filho selecionado
  const sid = ui.childId; if (!sid) return;
  const rows = [];
  const seen = new Set(state.events.filter(e => e.student_id === sid && e.kind === 'visualizou')
    .map(e => e.ref_type + ':' + (e.ref_id || e.ref_date)));
  for (const a of absencesOf(sid)) {
    const k = 'falta:' + a.date;
    if (!seen.has(k)) rows.push({ student_id: sid, guardian_cpf: '', kind: 'visualizou', ref_type: 'falta', ref_id: a.id, ref_date: a.date });
  }
  for (const w of state.warnings.filter(w => w.student_id === sid)) {
    const k = 'advertencia:' + w.id;
    if (!seen.has(k)) rows.push({ student_id: sid, guardian_cpf: '', kind: 'visualizou', ref_type: 'advertencia', ref_id: w.id, ref_date: w.date });
  }
  if (!rows.length) return;
  try { await insert('guardian_events', rows); } catch {}
}

/* ---------- Interface da escola ---------- */
function topbar(who) {
  $('#topbar').classList.remove('hidden');
  $('#schoolTitle').textContent = BRAND_NAME;
  document.title = BRAND_FULL;
  const escolaNome = state?.settings?.school_name;
  $('#whoami').textContent = (escolaNome ? escolaNome + ' · ' : '') + who;
  const years = [...new Set(state.classes.map(c => c.year))].sort((a, b) => b - a);
  $('#yearSel').innerHTML = years.map(y => `<option ${y === ui.year ? 'selected' : ''}>${y}</option>`).join('');
  $('#yearSel').onchange = e => { ui.year = +e.target.value; ui.classId = null; if (isProtecao()) return; loadData().then(() => schoolSession ? renderSchool() : renderGuardian()); };
  const unitWrap = $('#unitWrap'), unitSel = $('#unitSel');
  if (unitWrap && unitSel) {
    const units = Array.isArray(state?.units) ? state.units.filter(u => u.active !== false) : [];
    if (schoolSession && units.length) {
      unitWrap.classList.remove('hidden');
      if (isAdmRole()) {
        unitSel.disabled = false;
        unitSel.innerHTML = unitOptions(ui.unitId, 'Todas as unidades');
      } else {
        unitSel.disabled = true;
        unitSel.innerHTML = unitOptions(profile?.unit_id || units[0].id, '');
        if (profile?.unit_id) unitSel.value = profile.unit_id;
      }
      unitSel.onchange = () => { ui.unitId = unitSel.value; ui.classId = null; renderSchool(); };
    } else unitWrap.classList.add('hidden');
  }
  $('#btnLogout').onclick = logout;
  $('#btnRefresh').onclick = () => syncNow(true);
}

/* ---------- Menu hambúrguer (☰) ---------- */
function setupHamburger(items) {
  let btn = $('#btnBurger');
  if (!btn) {
    btn = document.createElement('button');
    btn.id = 'btnBurger'; btn.type = 'button'; btn.textContent = '☰';
    btn.setAttribute('aria-label', 'Abrir menu'); btn.className = 'burger';
    $('#topbar').prepend(btn);
    const drawer = document.createElement('div');
    drawer.id = 'drawer'; drawer.className = 'drawer hidden';
    drawer.innerHTML = '<div class="drawer-panel"><img class="brand-logo-sm" src="logo.webp" alt="Logo ' + BRAND_FULL + '"><div class="drawer-head"><b>Menu</b><button type="button" id="drawerClose" class="secondary">✕</button></div><nav id="drawerNav"></nav></div>';
    document.body.appendChild(drawer);
    drawer.addEventListener('click', e => { if (e.target === drawer) drawer.classList.add('hidden'); });
    drawer.querySelector('#drawerClose').onclick = () => drawer.classList.add('hidden');
    btn.onclick = () => drawer.classList.toggle('hidden');
    document.addEventListener('keydown', e => { if (e.key === 'Escape') drawer.classList.add('hidden'); });
  }
  const nav = $('#drawerNav');
  nav.innerHTML = items.map(([label, action, active]) => action.startsWith('__head')
    ? `<div class="drawer-head-sec">${esc(label)}</div>`
    : `<button type="button" class="drawer-item${active ? ' active' : ''}" data-drawer="${esc(action)}">${esc(label)}</button>`).join('');
  nav.querySelectorAll('[data-drawer]').forEach(b => b.onclick = () => {
    $('#drawer').classList.add('hidden');
    const a = b.dataset.drawer;
    if (a === '__logout') return logout();
    if (a === '__guardian') return renderGuardianLogin();
    if (a === '__school') return renderSchoolLogin();
    if (a === '__protecao') return renderSchoolLogin('protecao');
    if (a === '__home') return renderAccess();
    if (a.startsWith('#')) { document.querySelector(a)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    ui.view = a; renderSchool();
  });
}
const VIEWS = [
  ['painel','🏠 Painel'], ['chamada','✅ Chamada'], ['faltosos','🚫 Alunos com falta hoje'],
  ['alerta','🔔 Alerta de faltas'], ['provas','📄 Faltaram provas'], ['advertencias','⚠️ Notificações / Mediações'],
  ['boletim','📊 Boletim do dia'], ['conselho','🏛 Conselho Tutelar'],
  ['redeprotecao','🛡 Rede de Proteção'], ['atestados','🩺 Atestados'], ['informativos','📢 Informativos'],
  ['calendario','🗓 Calendário'], ['importar','📥 Importar'], ['usuarios','👥 Usuários e ajustes'],
  ['professores','👩‍🏫 Professores'], ['pedagogico','🧭 Acompanhamento pedagógico'],
  ['recados','📣 Recados da coordenação'], ['recadosturma','📝 Recados para a turma'],
  ['acompanhamento','📋 Acompanhamento do professor'], ['portalpais','👨‍👩‍👧 Portal dos responsáveis'],
  ['atrasados','⏰ Atrasados do dia'], ['corredor','🚶 Corredor'],
  ['leitor','📷 Leitor inteligente'], ['mediacaoprof','🤝 Mediação Professores'],
  ['saidasegura','🛟 Saída Segura'], ['lideranca','🎓 Reunião de Liderança'],
  ['chat','💬 Chat interno'], ['controle','🎛 Painel de controle'],
  ['possoajudar','💡 Posso ajudar'], ['lgpd','🔐 LGPD']
];
let lastSchoolView = '';
function renderSchool() {
  if (isProtecao()) return renderProtection();
  // Mesma tela: preserva rolagem, foco e campos (nada de voltar ao
  // início a cada clique/atualização). Troca de tela começa no topo.
  const sameView = lastSchoolView === ui.view && !!$('#view');
  const snap = sameView && typeof snapshotForm === 'function' ? snapshotForm() : null;
  lastSchoolView = ui.view;
  topbar((profile.name || profile.email) + ' — ' + roleLabel(profile.role));
  const allYearClasses = sortClasses(state.classes.filter(c => c.year === ui.year && classInUnit(c)));
  const yearClasses = ui.shiftFilter ? allYearClasses.filter(c => shiftLabel(c) === ui.shiftFilter) : allYearClasses;
  if (yearClasses.length && !yearClasses.some(c => c.id === ui.classId)) ui.classId = yearClasses[0].id;
  const regularClasses = yearClasses.filter(c => !isSpecial(c));
  const specialClasses = yearClasses.filter(isSpecial);
  const classOptions = list => list.map(c =>
    `<option value="${c.id}" ${c.id === ui.classId ? 'selected' : ''}>${esc(classLabel(c))} ${esc(c.grade)}</option>`).join('');
  const ADM_VIEWS = ['professores', 'pedagogico', 'atrasados', 'corredor', 'mediacaoprof', 'controle']; // só coordenação/ADM
  const CAD_VIEWS = ['portalpais', 'redeprotecao', 'atestados']; // + secretaria
  const PROF_VIEWS = ['recados'];
  const SEC_HIDDEN = ['acompanhamento', 'recadosturma', 'recados'];
  if (ADM_VIEWS.includes(ui.view) && !isAdmRole()) ui.view = 'painel';
  if (CAD_VIEWS.includes(ui.view) && !isCadastroRole()) ui.view = 'painel';
  if (isSecretaria() && SEC_HIDDEN.includes(ui.view)) ui.view = 'painel';
  if (PROF_VIEWS.includes(ui.view) && isCadastroRole()) ui.view = 'painel';
  // Permissão por módulo: tela bloqueada nem abre (volta ao painel).
  if (ui.view !== 'painel' && !canModule(ui.view)) ui.view = 'painel';
  const unread = unreadTeacherNotices().length;
  const unreadChat = (Array.isArray(state.internalMessages) ? state.internalMessages : [])
    .filter(m => m.recipient_id === profile.id && !m.read_at).length;
  const pendingClassNotices = isAdmRole() ? classNoticesPending().length : 0;
  const views = VIEWS.filter(([v]) => (v === 'painel' || canModule(v)) &&
      (!ADM_VIEWS.includes(v) || isAdmRole() || canModule(v)) &&
      (!CAD_VIEWS.includes(v) || isCadastroRole()) &&
      !(isSecretaria() && SEC_HIDDEN.includes(v)) &&
      (!PROF_VIEWS.includes(v) || !isCadastroRole()))
    .map(([v, l]) => [v,
      v === 'recados' && unread ? l + ' 🔴 ' + unread
      : v === 'recadosturma' && pendingClassNotices ? l + ' 🔴 ' + pendingClassNotices
      : v === 'pedagogico' && pendingClassNotices ? l + ' 🔴 ' + pendingClassNotices
      : v === 'chat' && unreadChat ? l + ' 🔴 ' + unreadChat
      : v === 'redeprotecao' && isCadastroRole() && Array.isArray(state.protectionReferrals) && state.protectionReferrals.filter(inSecretariaQueue).length
        ? l + ' 🔴 ' + state.protectionReferrals.filter(inSecretariaQueue).length + ' na secretaria'
      : l]);
  const GROUPS = [['Dia a dia',['painel','chamada','faltosos','atrasados','corredor','saidasegura','boletim']],
    ['Acompanhamento',['alerta','advertencias','acompanhamento','pedagogico','provas','atestados','conselho','redeprotecao','portalpais']],
    ['Comunicação',['chat','recados','recadosturma','informativos','lideranca']],
    ['Gestão e apoio',['controle','mediacaoprof','leitor','calendario','importar','professores','usuarios','possoajudar','lgpd']]];
  const byView = Object.fromEntries(views);
  const menuItems = [];
  GROUPS.forEach(([g, vs]) => { const items = vs.filter(v => byView[v]);
    if (items.length) { menuItems.push([g, '__head', false]);
      items.forEach(v => menuItems.push([byView[v], v, ui.view === v])); } });
  views.forEach(([v,l]) => { if (!menuItems.some(x => x[1] === v)) menuItems.push([l, v, ui.view === v]); });
  if (ui.view === 'usuarios') menuItems.push(['Nesta tela: Usuários','__head',false],
    ['👥 Usuários ativos e acessos','#usr-ativos',false],['🎉 Convidar usuário','#usr-convite',false],
    ['🏫 Unidades','#usr-unidades',false],['⚙️ Ajustes da escola','#usr-ajustes',false],
    ['🔒 Acessos e LGPD','#usr-lgpd',false],['🕘 Histórico','#usr-historico',false]);
  setupHamburger([...menuItems, ['Sair', '__logout', false]]);
  const myRoles = (Array.isArray(state.userRoles) ? state.userRoles : [])
    .filter(r => r.profile_id === profile.id);
  const roleSwitcher = myRoles.length > 1
    ? `<label style="flex:1">🔄 Meu cargo (trocar)
        <select id="roleSel">${myRoles.map(r =>
          `<option value="${esc(r.role)}|${esc(r.shift || '')}"
            ${r.role === profile.role && (r.shift || '') === (ui.shiftFilter || '') ? 'selected' : ''}>
            ${esc(roleLabel(r.role))}${r.shift ? ' · ' + esc(r.shift) : ''}</option>`).join('')}
        </select></label>` : '';
  $('#app').innerHTML = `
    <div class="card global-filter"><div class="row">
      <label style="flex:1">🌗 Turno (vale para tudo)
        <select id="shiftSel"><option value="">Todos os turnos (gestão)</option>
        ${['Matutino','Vespertino','Noturno','Integral'].map(x => `<option value="${x}" ${ui.shiftFilter === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      <label style="flex:1">📅 Data (vale para tudo) <input type="date" id="dateSel" value="${ui.date}"></label>
      ${roleSwitcher}
    </div>
    <p class="muted" style="margin:.3rem 0 0">Turno e data escolhidos aqui seguem em <b>todo o programa</b> (chamada, corredor, atrasados, notificações/mediações, portal...) e ficam salvos neste aparelho. Troque quando quiser.${myRoles.length > 1 ? ' Você tem <b>mais de um cargo</b> neste e-mail: troque em <b>Meu cargo</b>.' : ''}</p></div>
    <div class="tabs">${views.map(([v, l]) =>
      `<button data-view="${v}" class="${ui.view === v ? 'active' : ''}">${l}</button>`).join('')}</div>
    <div class="row">
      <div style="flex:2">${yearClasses.length
        ? classPickerHtml(yearClasses, ui.classId, 'data-pick-class')
        : '<p class="muted">Nenhuma turma neste turno. Troque o turno no topo ou escolha Todos os turnos.</p>'}</div>
      ${isAdmRole() ? '<button id="newClass" class="secondary">+ Turma</button>' : ''}${isCadastroRole() ? '<button id="newStudent" class="secondary">+ Aluno</button>' : ''}
      <button id="newSpecialClass" class="secondary">+ Chamada especial / eletiva ⭐</button>
    </div>
    <div id="view"></div>`;
  document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { ui.view = b.dataset.view; renderSchool(); });
  bindClassPicker(document, 'data-pick-class', v => { if (v) { ui.classId = +v; renderSchool(); } });
  $('#dateSel').onchange = e => { setGlobalDate(e.target.value); renderSchool(); };
  $('#shiftSel').onchange = e => { setGlobalShift(e.target.value);
    ui.occClassId = null; ui.portalClassId = null; renderSchool(); };
  const roleSel = $('#roleSel');
  if (roleSel) roleSel.onchange = async () => {
    const [role, shift] = roleSel.value.split('|');
    try {
      const r = await rpc('set_active_role', { p_role: role, p_shift: shift || '' });
      if (!r?.ok) throw new Error(r?.error || 'Não trocou o cargo.');
      if (shift) setGlobalShift(shift);
      await loadProfile(); await loadData(); ui.view = 'painel'; renderSchool();
      toast('Agora você está como ' + roleLabel(role) + (shift ? ' · ' + shift : '') + '. 🔄');
    } catch (e) { toast(dbErrorPT(e) + ' (rode o SQL atualizar-2026-12-27d.sql)'); renderSchool(); }
  };
  if (isAdmRole()) $('#newClass').onclick = () => newClassModal(false);
  if (isCadastroRole()) $('#newStudent').onclick = () => studentModal(null);
  // Professor também cria chamada especial / turma de eletiva e fica
  // responsável por ela (liberado automaticamente).
  $('#newSpecialClass').onclick = () => newClassModal(true);
  clearTimeout(window.__redeTimer);
  const fn = { painel: viewPainel, chamada: viewChamada, faltosos: viewFaltosos, alerta: viewAlerta,
    provas: viewProvas, advertencias: viewAdvertencias, boletim: viewBoletim, conselho: viewConselho,
    redeprotecao: viewRedeProtecao, atestados: viewAtestados,
    informativos: viewInformativos, calendario: viewCalendario, importar: viewImportar, usuarios: viewUsuarios, professores: viewProfessores, pedagogico: viewPedagogico, recados: viewRecadosProfessor, recadosturma: viewRecadosTurma, acompanhamento: viewAcompanhamento, portalpais: viewPortalPais,
    atrasados: el => viewOccurrences(el, 'atrasado'), corredor: el => viewOccurrences(el, 'corredor'), leitor: viewLeitor, mediacaoprof: viewMediacaoProf, saidasegura: viewSaidaSegura, lideranca: viewLideranca, chat: viewChat, controle: viewControle, possoajudar: viewPossoAjudar, lgpd: viewLGPD }[ui.view];
  fn($('#view'));
  document.querySelectorAll('[data-hist]').forEach(a => a.onclick = e => { e.preventDefault(); historicoModal(+a.dataset.hist); });
  if (snap) restoreForm(snap);
}
function modal(html) {
  $('#modalCard').innerHTML = html + '<p><button class="secondary" onclick="closeModal()">Fechar</button></p>';
  $('#modal').classList.remove('hidden');
}
function closeModal() {
  $('#modal').classList.add('hidden');
  if (typeof applyPendingSync === 'function') applyPendingSync();
}
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
async function copyText(text, btn) {
  try { await navigator.clipboard.writeText(text); toast('Copiado!'); }
  catch { toast('Selecione o texto e copie manualmente.'); }
}
function msgFalta(s, cls) {
  return `Olá, ${s.guardian_name || 'responsável'}! Aqui é da ${state.settings.school_name || 'escola'}. ` +
    `Informamos que ${s.name}, da turma ${classLabel(cls)}, faltou hoje (${fmtDate(ui.date)}). ` +
    `Pedimos, por gentileza, que justifique a falta pelo telefone ${state.settings.school_phone || 'da escola'}.\n\n` +
    withPortalLink(legalAbsenceText(s));
}

/* ---------- Sinalização dos acompanhamentos ----------
   🟢 verde = positivo/boa evolução · 🔵 azul = atenção, acompanhar
   de perto · 🟡 amarela = alerta, precisa de ação. */
const SIGNALS = { verde: ['🟢', 'Verde — positivo'], azul: ['🔵', 'Azul — atenção'],
  amarela: ['🟡', 'Amarela — alerta'] };
const SIGNAL_ORDER = ['verde', 'azul', 'amarela'];
const SIGNAL_LEGEND = 'Sinalização: 🟢 <b>verde</b> = positivo/boa evolução · ' +
  '🔵 <b>azul</b> = atenção, acompanhar de perto · 🟡 <b>amarela</b> = alerta, precisa de ação.';
const signalBadge = c => { const k = SIGNALS[c] ? c : 'azul';
  return `<span class="badge signal-${k}">${SIGNALS[k][0]} ${k}</span>`; };
const signalSelectHtml = (id, val) => `<label>Sinalização
  <select id="${id}">${SIGNAL_ORDER.map(c =>
    `<option value="${c}" ${(val || 'azul') === c ? 'selected' : ''}>${SIGNALS[c][0]} ${SIGNALS[c][1]}</option>`).join('')}
  </select></label>`;
const signalFilterHtml = (list) => `<div class="chips">
  <button type="button" class="chip ${!ui.followSignal ? 'on' : ''}" data-signal-filter="">Todas (${list.length})</button>
  ${SIGNAL_ORDER.map(c => `<button type="button" class="chip ${ui.followSignal === c ? 'on' : ''}"
    data-signal-filter="${c}">${SIGNALS[c][0]} ${c} (${list.filter(f => (f.signal || 'azul') === c).length})</button>`).join('')}
  </div><p class="muted">${SIGNAL_LEGEND}</p>`;
const bySignal = list => ui.followSignal
  ? list.filter(f => (f.signal || 'azul') === ui.followSignal) : list;
function bindSignalFilter(root) {
  root.querySelectorAll('[data-signal-filter]').forEach(b => b.onclick = () => {
    ui.followSignal = b.dataset.signalFilter; renderSchool(); });
}

/* ---------- Contatos adicionais do aluno ----------
   Responsável NÃO edita nem exclui contato/cadastro: só ADICIONA
   um novo contato (RPC guardian_add_contact). Coordenação/ADM
   edita tudo; professor só lê. */
const contactsOf = sid => (Array.isArray(state?.studentContacts) ? state.studentContacts : [])
  .filter(c => c.student_id === sid);
const contactLine = c => `<b>${esc(c.name)}</b>${c.relationship ? ' (' + esc(c.relationship) + ')' : ''}
  — ${esc(c.phone)} <span class="muted">${c.source === 'responsavel'
    ? 'adicionado pelo responsável' : 'adicionado pela escola'} em ${fmtDate(String(c.created_at || '').slice(0, 10))}</span>`;
function contactsSchoolHtml(sid) {
  if (!Array.isArray(state.studentContacts))
    return '<p class="muted">Contatos adicionais: rode o SQL atualizar-2026-12-27b.sql para ativar.</p>';
  const list = contactsOf(sid);
  return `<h4>Contatos adicionais (${list.length})</h4>
    ${list.map(c => `<p>${contactLine(c)}
      ${isCadastroRole() ? `<button class="secondary" data-contact-edit="${c.id}">✏️ Editar</button>
        <button class="secondary" data-contact-del="${c.id}">Excluir</button>` : ''}</p>`).join('')
      || '<p class="muted">Nenhum contato adicional. O responsável pode adicionar pelo portal; a coordenação edita aqui.</p>'}
    ${isAdmRole() ? `<div class="row">
      <input id="ctName" placeholder="Nome do contato">
      <input id="ctPhone" placeholder="Telefone com DDD">
      <input id="ctRel" placeholder="Parentesco">
      <button id="ctAdd" data-sid="${sid}">Adicionar contato</button></div>` : ''}`;
}
function bindContactsSchool(root, refresh) {
  const add = root.querySelector('#ctAdd');
  if (add) add.onclick = async () => {
    const name = $('#ctName').value.trim(), phone = $('#ctPhone').value.trim();
    if (!name || digits(phone).length < 8) return toast('Informe nome e telefone com DDD.');
    try {
      await insert('student_contacts', [{ student_id: +add.dataset.sid, name, phone,
        relationship: $('#ctRel').value.trim(), source: 'escola',
        added_by_name: profile.name || profile.email }]);
      await loadData(); renderSchool(); refresh(); toast('Contato adicionado.');
    } catch (e) { toast(e.message); }
  };
  root.querySelectorAll('[data-contact-del]').forEach(b => b.onclick = async () => {
    if (!confirm('Excluir este contato?')) return;
    try { await del('student_contacts', '?id=eq.' + b.dataset.contactDel);
      await loadData(); renderSchool(); refresh(); toast('Contato excluído.'); }
    catch (e) { toast(e.message); }
  });
  root.querySelectorAll('[data-contact-edit]').forEach(b => b.onclick = async () => {
    const c = contactsOf(+b.closest('[data-sid]')?.dataset.sid || 0)
      .find(x => x.id === +b.dataset.contactEdit)
      || (state.studentContacts || []).find(x => x.id === +b.dataset.contactEdit);
    if (!c) return;
    const name = prompt('Nome do contato:', c.name); if (name === null) return;
    const phone = prompt('Telefone com DDD:', c.phone); if (phone === null) return;
    const relationship = prompt('Parentesco:', c.relationship || ''); if (relationship === null) return;
    try { await patch('student_contacts', '?id=eq.' + c.id,
        { name: name.trim(), phone: phone.trim(), relationship: relationship.trim(),
          updated_at: new Date().toISOString() });
      await loadData(); renderSchool(); refresh(); toast('Contato atualizado.'); }
    catch (e) { toast(e.message); }
  });
}

/* ---------- Recados aos professores (visto) ---------- */
const teacherNoticesList = () => Array.isArray(state?.teacherNotices) ? state.teacherNotices : [];
const noticeReadsList = () => Array.isArray(state?.teacherNoticeReads) ? state.teacherNoticeReads : [];
function unreadTeacherNotices() {
  if (!schoolSession || isAdmRole() || !Array.isArray(state?.teacherNotices)) return [];
  const seen = new Set(noticeReadsList().filter(r => r.profile_id === profile?.id).map(r => r.notice_id));
  return teacherNoticesList().filter(n => !seen.has(n.id));
}
async function markTeacherNoticesSeen(ids) {
  const unread = unreadTeacherNotices()
    .filter(n => !ids || ids.includes(n.id));
  if (!unread.length) return;
  try {
    await upsert('teacher_notice_reads',
      unread.map(n => ({ notice_id: n.id, profile_id: profile.id })), 'notice_id,profile_id');
    const now = new Date().toISOString();
    state.teacherNoticeReads = [...noticeReadsList(),
      ...unread.map(n => ({ notice_id: n.id, profile_id: profile.id, read_at: now }))];
  } catch {}
}
function viewPainel(el) {
  const yearClasses = sortClasses(state.classes.filter(c => c.year === ui.year && classInUnit(c) &&
    (!ui.shiftFilter || shiftLabel(c) === ui.shiftFilter)));
  const totalStudents = state.enrollments.filter(e => e.year === ui.year && classInUnit(classById(e.class_id)) && inGlobalShift(classById(e.class_id))).length;
  const faltasHoje = state.attendance.filter(a => a.date === ui.date && a.status === 'falta' && classInUnit(classById(a.class_id)) && inGlobalShift(classById(a.class_id))).length;
  const adv = state.warnings.filter(w => classInUnit(classById(w.class_id)) && inGlobalShift(classById(w.class_id))).length;
  const retornos = state.events.filter(e => e.kind !== 'visualizou' && studentInUnit(e.student_id)).length;
  const justCount = state.events.filter(e => e.kind === 'justificativa' && studentInUnit(e.student_id)).length;
  const atestCount = state.events.filter(e => e.kind === 'justificativa' && e.attachment_path && studentInUnit(e.student_id)).length;
  const teachersCount = (state.profiles || []).filter(x => x.role === 'professor').length;
  const pedCount = Array.isArray(state.pedagogicalFollowups) ? state.pedagogicalFollowups.length : null;
  const unreadCount = unreadTeacherNotices().length;
  const pendingClassNotices = classNoticesPending().length;
  const buscaAlert = absenceAlertRows();
  const statCard = (n, label, go, extra) =>
    `<div class="card stat-card" data-panel-go="${go}" title="Clique para abrir"><div class="stat">${n}</div>${label}${extra || ''}<br><span class="muted">clique para ver →</span></div>`;
  el.innerHTML = `
    <div class="grid">
      ${statCard(yearClasses.length, '🏫 Turmas em ' + ui.year + (ui.shiftFilter ? ' · ' + ui.shiftFilter : ''), 'chamada')}
      ${statCard(totalStudents, '🎒 Alunos matriculados', 'chamada')}
      ${statCard(faltasHoje, '🚫 Faltas em ' + fmtDate(ui.date), 'faltosos')}
      ${canModule('advertencias') ? statCard(adv, '⚠️ Notificações / Mediações registradas', 'advertencias') : ''}
      ${canModule('retorno_responsavel') ? statCard(retornos, '↩️ Retornos de responsáveis (ciente/justificativa)', isCadastroRole() ? 'justificativas' : 'faltosos',
        isCadastroRole() ? '<br><button class="secondary" id="panelJusts">📝 Justificativas de falta por turma (' + justCount + ')</button>' : '') : ''}
      ${isAdmRole() ? statCard(teachersCount, '👩‍🏫 Professores cadastrados', 'professores') : ''}
      ${isAdmRole() ? statCard(pedCount ?? '—', '🧭 Acompanhamentos pedagógicos', 'pedagogico') : ''}
      ${isAdmRole() ? statCard(pendingClassNotices ? '🔴 ' + pendingClassNotices : '0',
        '📝 Recados para a turma aguardando aprovação', 'recadosturma-aprovar') : ''}
      ${!isCadastroRole() && Array.isArray(state.classNotices) ? statCard(
        state.classNotices.filter(n => n.status === 'pendente').length,
        '📝 Meus recados para a turma aguardando aprovação', 'recadosturma') : ''}
      ${!isCadastroRole() ? statCard(unreadCount ? '🔴 ' + unreadCount : teacherNoticesList().length,
        unreadCount ? '📣 Recados novos da coordenação' : '📣 Recados da coordenação', 'recados') : ''}
      ${!isCadastroRole() && Array.isArray(state.teacherPedNotices) && state.teacherPedNotices.length
        ? statCard(state.teacherPedNotices.length, '🔔 Notificações da coordenação (ciência registrada)', 'recados') : ''}
      ${canModule('acompanhamento') && Array.isArray(state.followups) ? statCard(
          SIGNAL_ORDER.map(c => signalBadge(c) + ' ' + state.followups.filter(f =>
            (f.signal || 'azul') === c && (isAdmRole() ? f.sent_to_coordination : true)).length).join(' '),
          '📋 Acompanhamentos por sinalização', 'acompanhamento') : ''}
      ${isCadastroRole() && Array.isArray(state.protectionReferrals)
        ? (() => { const enviados = state.protectionReferrals.filter(r =>
              !r.deleted_at && ['enviado_conselho','retorno'].includes(r.flow_status || 'enviado_conselho')).length;
            const presentes = (Array.isArray(state.protectionPresent) ? state.protectionPresent : [])
              .filter(x => inGlobalShift(classById(x.class_id))).length;
            return statCard(enviados + ' <span class="muted" style="font-size:1rem">enviados</span> · ' +
              presentes + ' <span class="muted" style="font-size:1rem">presente(s) hoje</span>',
              '🛡 Rede de Proteção — encaminhados ao Conselho', 'redeprotecao'); })() : ''}
      ${isCadastroRole() ? statCard(atestCount, '🩺 Atestados com anexo', 'atestados') : ''}
      ${isCadastroRole() && Array.isArray(state.protectionReferrals)
        ? statCard((() => { const n = state.protectionReferrals.filter(inSecretariaQueue).length; return n ? '🔴 ' + n : '0'; })(),
            isSecretaria() ? '🗂 Fila da secretaria: anexar e enviar ao Conselho' : '🗂 Fila da secretaria (fluxo Conselho)', 'redeprotecao') : ''}
      ${canModule('alerta') ? statCard(buscaAlert.length ? '🔴 ' + buscaAlert.length : '0',
        '🔎 Busca ativa: faltou +2 dias seguidos e presente hoje, ou +6 faltas no mês', 'buscaalerta') : ''}
      ${isAdmRole() ? statCard(occToday('atrasado').length, '⏰ Atrasados do dia', 'atrasados') : ''}
      ${isAdmRole() ? statCard(occToday('corredor').length, '🚶 Corredor (ocorrências do dia)', 'corredor') : ''}
      ${isCadastroRole() ? statCard(
          (Array.isArray(state.guardianVisits) ? state.guardianVisits : [])
            .filter(v => v.status === 'compareceu').length + ' / ' +
          (Array.isArray(state.guardianVisits) ? state.guardianVisits : [])
            .filter(v => v.status === 'chamado').length,
          '🤝 Atendimentos: responsáveis compareceram / chamados', 'portalpais') : ''}
    </div>
    ${canModule('alerta') ? `<div class="card" id="busca-alerta"><h3>🔎 Alerta de busca ativa (${buscaAlert.length})</h3>
      <p class="muted">Aluno que faltou <b>mais de 2 dias seguidos e está presente hoje</b> (aproveitar para conversar)
      ou com <b>mais de 6 faltas no mês</b>. Clique para registrar a conversa / o retorno do aluno.</p>
      ${buscaAlert.map(r => `<p><b>${esc(classLabel(r.cls) || '—')}</b> ·
        <a href="#" data-busca-student="${r.s.id}" class="name-alert">${esc(r.s.name)}</a>
        ${r.presentToday ? '<span class="badge ok">presente hoje</span>' : ''}
        ${r.streak > 2 ? `<span class="badge vermelha">${r.streak} dias seguidos de falta</span>` : ''}
        ${r.monthAbs > 6 ? `<span class="badge laranja">${r.monthAbs} faltas no mês</span>` : ''}
        <br><span class="muted">${activeSearchSummary(r.s.id)}</span>
        <button class="secondary" data-busca-open="${r.s.id}">🔎 Busca ativa / retorno</button></p>`).join('')
        || '<p class="muted">Nenhum aluno neste alerta agora. 🎉</p>'}
    </div>` : ''}
    ${canModule('advertencias') ? `<div class="card"><h3>Notificações / Mediações por turma (${adv})</h3>
      ${warningsByClass().map(([cid, ws]) => `<p><b>Turma ${esc(classLabel(classById(cid)) || '—')}</b> — ${ws.length} notificação/mediação(s)
        ${ws.slice(0, 5).map(w => `<br><span class="muted">${fmtDate(w.date)} · <a href="#" data-hist="${w.student_id}">${esc(studentById(w.student_id)?.name || '')}</a> · ${esc(w.occurrence)}</span>`).join('')}
        ${ws.length > 5 ? `<br><span class="muted">… e mais ${ws.length - 5} na aba Notificações / Mediações</span>` : ''}</p>`).join('') || '<p class="muted">Nenhuma notificação/mediação registrada.</p>'}
      <button class="secondary" id="panelPrintWarn">🖨 Imprimir notificações/mediações por turma</button>
    </div>` : ''}
    <div class="card"><h3>Turmas</h3>
      ${sortClasses(yearClasses.filter(c => !isSpecial(c))).map(c => `<p><b>${esc(classLabel(c))}</b> ${esc(c.grade)} — ${classStudents(c.id).length} alunos
        <button class="secondary" data-open-class="${c.id}">Abrir chamada</button>
        ${isAdmRole() ? `<button class="secondary" data-edit-class="${c.id}">✏️ Editar turma/período</button>
        <button class="danger" data-del-class="${c.id}">🗑 Excluir turma</button>` : ''}</p>`).join('') || '<p class="muted">Nenhuma turma regular neste período. O ADM cria em “+ Turma”.</p>'}
    </div>
    ${!canModule('acompanhamento') ? '' : `<div class="card"><h3>📋 Acompanhamento do professor ${isAdmRole() ? '(coordenação)' : ''}</h3>
      ${!Array.isArray(state.followups)
        ? '<p class="imp-alert"><b>Falta ativar no banco:</b> rode o SQL <b>atualizar-acompanhamento.sql</b> (ou o CORRIGIR-portal-pais.sql) no Supabase.</p>'
        : isAdmRole()
          ? `<p><b>${state.followups.filter(f => f.sent_to_coordination).length}</b> acompanhamento(s) enviado(s) à coordenação ·
             <b>${(state.pedAlerts || []).filter(a => a.status === 'aberta').length}</b> alerta(s) pedagógico(s) aberto(s) no bilhete da coordenação.</p>`
          : `<p><b>${state.followups.length}</b> acompanhamento(s) seu(s) ·
             <b>${(state.pedAlerts || []).filter(a => a.status === 'aberta').length}</b> alerta(s) pedagógico(s) aberto(s).
             Registre clicando no nome do aluno na chamada.</p>`}
      <p class="muted">${SIGNAL_LEGEND}</p>
      <button class="secondary" id="panelAcomp">Abrir acompanhamento do professor</button>
    </div>`}
    ${isCadastroRole() ? `<div class="card"><h3>🛡 Rede de Proteção — Conselho Tutelar</h3>
      ${!Array.isArray(state.protectionReferrals)
        ? '<p class="imp-alert"><b>Falta ativar no banco:</b> rode o SQL <b>atualizar-rede-protecao.sql</b> (ou o CORRIGIR-portal-pais.sql) no Supabase.</p>'
        : `<p><b>${state.protectionReferrals.filter(r => !r.deleted_at && !['resolvido','arquivado'].includes(r.status)).length}</b> encaminhamento(s) em aberto ·
           <b>${state.protectionReferrals.filter(r => !r.deleted_at).length}</b> no total ·
           <b>${(state.protectionUpdates || []).length}</b> retorno(s)/atualização(ões) registrados.</p>
           ${(state.protectionUpdates || []).slice(0, 3).map(u => { const r = state.protectionReferrals.find(x => x.id === u.referral_id);
             return `<p><span class="muted">${fmtDateTime(u.created_at)}</span> · <b>${esc(studentById(r?.student_id)?.name || 'aluno')}</b> — ${esc(PROTECTION_STATUS[u.status] || u.kind)}${u.message ? ': ' + esc(u.message) : ''}</p>`; }).join('')}`}
      <button class="secondary" id="panelRede">🛡 Abrir Rede de Proteção</button>
      <button class="secondary" id="panelAtestados">🩺 Atestados com anexo (${atestCount})</button>
    </div>` : ''}
    <div class="card"><h3>⭐ Turmas especiais (eletivas / dias especiais)</h3>
      ${sortClasses(yearClasses.filter(isSpecial)).map(c => `<p><b>${esc(classLabel(c))}</b> ${esc(c.grade)} — ${classStudents(c.id).length} alunos de várias salas
        <button class="secondary" data-open-class="${c.id}">Abrir chamada</button>
        <button class="secondary" data-manage-special="${c.id}">Gerenciar alunos</button>
        ${(isAdmRole() || c.created_by === profile?.id) ? `<button class="secondary" data-edit-class="${c.id}">✏️ Editar turma/período</button>` : ''}
        ${isAdmRole() ? `<button class="secondary" data-clear-special="${c.id}">🧹 Limpar eletiva</button>
        <button class="danger" data-del-class="${c.id}">🗑 Excluir turma</button>` : ''}</p>`).join('')
        || '<p class="muted">Nenhuma turma especial. Crie em “+ Chamada especial / eletiva ⭐” e misture alunos de várias salas.</p>'}
    </div>`;
  el.querySelectorAll('[data-panel-go]').forEach(card => card.onclick = e => {
    if (e.target.closest('button')) return;
    const go = card.dataset.panelGo;
    if (go === 'buscaalerta') { document.querySelector('#busca-alerta')?.scrollIntoView({ behavior: 'smooth' }); return; }
    if (go === 'recadosturma-aprovar') { ui.pedTab = 'recadosturma'; ui.view = 'pedagogico'; renderSchool();
      setTimeout(() => document.querySelector('#recados-turma-aprovacao')?.scrollIntoView({ behavior: 'smooth' }), 50); return; }
    if (go === 'justificativas') { ui.view = 'portalpais'; ui.justClassFilter = ''; renderSchool();
      setTimeout(() => document.querySelector('#justificativas-por-turma')?.scrollIntoView({ behavior: 'smooth' }), 50); return; }
    ui.view = go; renderSchool();
    if (go === 'redeprotecao') setTimeout(() => document.querySelector('#rede-protecao')?.scrollIntoView({ behavior: 'smooth' }), 50);
    if (go === 'atestados') setTimeout(() => document.querySelector('#atestados')?.scrollIntoView({ behavior: 'smooth' }), 50);
  });
  el.querySelectorAll('[data-open-class]').forEach(b => b.onclick = () => { ui.classId = +b.dataset.openClass; ui.view = 'chamada'; renderSchool(); });
  const ppw = $('#panelPrintWarn'); if (ppw) ppw.onclick = () => printWarnings(null);
  el.querySelectorAll('[data-manage-special]').forEach(b => b.onclick = () => manageSpecialModal(+b.dataset.manageSpecial));
  el.querySelectorAll('[data-edit-class]').forEach(b => b.onclick = () => editClassModal(+b.dataset.editClass));
  el.querySelectorAll('[data-del-class]').forEach(b => b.onclick = () => deleteClassFlow(+b.dataset.delClass));
  el.querySelectorAll('[data-clear-special]').forEach(b => b.onclick = () => clearSpecialFlow(+b.dataset.clearSpecial));
  const pac = $('#panelAcomp'); if (pac) pac.onclick = () => { ui.view = 'acompanhamento'; renderSchool(); };
  const pj = $('#panelJusts'); if (pj) pj.onclick = () => { ui.view = 'portalpais'; ui.justClassFilter = ''; renderSchool();
    setTimeout(() => document.querySelector('#justificativas-por-turma')?.scrollIntoView({ behavior: 'smooth' }), 50); };
  const pr = $('#panelRede'); if (pr) pr.onclick = () => { ui.view = 'redeprotecao'; renderSchool();
    setTimeout(() => document.querySelector('#rede-protecao')?.scrollIntoView({ behavior: 'smooth' }), 50); };
  el.querySelectorAll('[data-busca-student],[data-busca-open]').forEach(b => b.onclick = e => {
    e.preventDefault(); buscaAtivaModal(+(b.dataset.buscaStudent || b.dataset.buscaOpen));
  });
  const pa = $('#panelAtestados'); if (pa) pa.onclick = () => { ui.view = 'atestados'; renderSchool();
    setTimeout(() => document.querySelector('#atestados')?.scrollIntoView({ behavior: 'smooth' }), 50); };
}

function viewChamada(el) {
  if (!ui.classId) { el.innerHTML = '<div class="card">Crie uma turma primeiro.</div>'; return; }
  const cls = classById(ui.classId);
  const special = isSpecial(cls);
  const students = classStudents(ui.classId);
  const att = Object.fromEntries(state.attendance.filter(a => a.date === ui.date && a.class_id === ui.classId).map(a => [a.student_id, a.status]));
  el.innerHTML = `<div class="card"><h3>Chamada — ${esc(classLabel(cls))} em ${fmtDate(ui.date)}</h3>
    ${special ? `<p class="muted">⭐ Turma especial (eletiva / dia especial): alunos de várias salas. A falta aqui <b>não</b> apaga a chamada da turma regular do aluno no mesmo dia.</p>
    <button class="secondary" id="manageSpecial">Gerenciar alunos da turma especial</button>
    ${isAdmRole() ? '<button class="secondary" id="clearSpecial">🧹 Limpar eletiva (alunos e chamada)</button>' : ''}` : ''}
    ${isAdmRole() ? '<button class="danger" id="delClass">🗑 Excluir esta turma</button>' : ''}
    <p class="muted">Todos começam <b>presentes</b>. Clique só em quem faltou. Aluno <b>transferido</b> fica cinza e não tem opção de falta. Clicando no <b>nome</b> do aluno você marca falta e registra observação oral (notificação/mediação oral/elogio). Salva na hora no banco único.</p>
    <table><tr><th>Nº${special ? ' (origem)' : ''}</th><th>Aluno</th>${special ? '<th>Turma de origem</th>' : ''}<th>Situação</th><th></th></tr>
    ${students.map(s => {
      const falta = att[s.id] === 'falta';
      const transferido = isTransferredSituation(s.situation);
      return `<tr class="${transferido ? 'transferred' : (falta ? 'absent' : '')}"><td>${s.call_number ?? ''}</td>
        <td><a href="#" data-ficha="${s.id}">${esc(s.name)}</a>${transferido ? ' <span class="badge transferred-badge">transferido</span>' : ''}</td>
        ${special ? `<td>${esc(s.originClass?.name || '—')}</td>` : ''}
        <td>${transferido ? '<span class="badge transferred-badge">Transferido</span>' : (falta ? '<span class="badge vermelha">FALTA</span>' : '<span class="badge ok">Presente</span>')}</td>
        <td>${transferido ? '<span class="muted">sem chamada</span>' : `<button class="${falta ? 'secondary' : 'danger'}" data-toggle="${s.id}">${falta ? 'Desfazer falta' : 'Marcar falta'}</button>`}</td></tr>`;
    }).join('') || `<tr><td colspan="${special ? 5 : 4}">${special ? 'Nenhum aluno nesta turma especial ainda. Clique em “Gerenciar alunos” e marque alunos de várias salas.' : 'Sem alunos nesta turma.'}</td></tr>`}
    </table></div>`;
  const ms = $('#manageSpecial'); if (ms) ms.onclick = () => manageSpecialModal(ui.classId);
  const cs = $('#clearSpecial'); if (cs) cs.onclick = () => clearSpecialFlow(ui.classId);
  const dc = $('#delClass'); if (dc) dc.onclick = () => deleteClassFlow(ui.classId);
  el.querySelectorAll('[data-toggle]').forEach(b => b.onclick = async () => {
    const sid = +b.dataset.toggle;
    const falta = att[sid] === 'falta';
    b.disabled = true;
    try {
      await saveAttendance(sid, ui.classId, falta ? 'presente' : 'falta');
      // Atualiza só o estado local e a tela (rolagem preservada):
      // nada de recarregar o banco inteiro a cada clique da chamada.
      const cur = state.attendance.find(a => a.student_id === sid &&
        a.class_id === ui.classId && a.date === ui.date);
      if (cur) cur.status = falta ? 'presente' : 'falta';
      else state.attendance.push({ id: -Date.now(), student_id: sid,
        class_id: ui.classId, date: ui.date, status: falta ? 'presente' : 'falta' });
      audit(falta ? 'Desfez falta' : 'Marcou falta', (studentById(sid)?.name || '') + ' em ' + ui.date);
      renderSchool();
    } catch (e) { b.disabled = false; toast(e.message); }
  });
  el.querySelectorAll('[data-ficha]').forEach(a => a.onclick = e => { e.preventDefault(); studentDayModal(+a.dataset.ficha, ui.classId); });
}

/* ---------- Justificativa coletiva dos alunos com falta do dia ----------
   Coordenação/ADM justifica todos os alunos com falta do dia de uma vez
   (falta de transporte, eventualidade...). Grava 1 guardian_event
   kind='justificativa' source='escola' por aluno, ligado à
   collective_justifications: conta no alerta/Conselho/portal e
   NÃO sobrescreve justificativa individual do responsável. */
const COLLECTIVE_REASONS = ['Falta de transporte', 'Eventualidade', 'Clima / estrada', 'Evento da escola', 'Outro'];
const collectiveList = () => Array.isArray(state?.collectiveJustifications) ? state.collectiveJustifications : null;
function faltososRows(scopeClassId) {
  return state.attendance.filter(a => a.date === ui.date && a.status === 'falta' &&
      classInUnit(classById(a.class_id)) &&
      (!ui.shiftFilter || shiftLabel(classById(a.class_id)) === ui.shiftFilter) &&
      (!scopeClassId || a.class_id === scopeClassId))
    .map(a => ({ a, s: studentById(a.student_id), c: classById(a.class_id) })).filter(r => r.s)
    .sort(byClassThenCall(r => r.s, r => r.c));
}
function collectiveJustifyModal() {
  if (!isAdmRole()) return toast('Só a coordenação/ADM pode justificar coletivamente. Secretaria: somente leitura nos alunos com falta.');
  if (!collectiveList()) return toast('Falta ativar no banco: rode o SQL atualizar-justificativa-coletiva.sql no Supabase → Correr.');
  let reason = COLLECTIVE_REASONS[0], scope = 'todos';
  const draw = () => {
    const rows = faltososRows(scope === 'turma' ? ui.classId : null);
    const already = rows.filter(r => justificationForAbsence(r.a));
    const todo = rows.filter(r => !justificationForAbsence(r.a));
    modal(`<h3>✅ Justificar todos os alunos com falta do dia</h3>
      <p class="muted">Data: <b>${fmtDate(ui.date)}</b>${ui.shiftFilter ? ' · período <b>' + esc(ui.shiftFilter) + '</b>' : ''}${effectiveUnitId() ? ' · unidade <b>' + esc(unitById(+effectiveUnitId())?.name || '') + '</b>' : ''}
      — para falta de transporte, eventualidade e casos parecidos. Fica registrado quem fez.</p>
      <label>Quem entra</label>
      <div class="chips">
        <button type="button" class="chip ${scope === 'todos' ? 'on' : ''}" data-col-scope="todos">Todos os alunos com falta do dia</button>
        <button type="button" class="chip ${scope === 'turma' ? 'on' : ''}" data-col-scope="turma">Só a turma selecionada (${esc(classLabel(classById(ui.classId)) || '—')})</button>
      </div>
      <label>Motivo</label>
      <div class="chips">${COLLECTIVE_REASONS.map(r =>
        `<button type="button" class="chip ${reason === r ? 'on' : ''}" data-col-reason="${esc(r)}">${esc(r)}</button>`).join('')}</div>
      <label>Texto (opcional)</label>
      <input id="colText" placeholder="Ex.: ônibus escolar não passou na linha do interior">
      <p class="imp-alert"><b>${todo.length} aluno(s)</b> serão justificados agora
        (${[...new Set(todo.map(r => classLabel(r.c)))].join(', ') || 'nenhuma turma'}).
        ${already.length ? `<b>${already.length}</b> já têm justificativa e serão <b>pulados</b> (a do responsável não é sobrescrita).` : ''}</p>
      <button id="colConfirm" ${todo.length ? '' : 'disabled'}>Confirmar — justificar ${todo.length} aluno(s)</button>`);
    document.querySelectorAll('[data-col-scope]').forEach(b => b.onclick = () => { scope = b.dataset.colScope; draw(); });
    document.querySelectorAll('[data-col-reason]').forEach(b => b.onclick = () => { reason = b.dataset.colReason; draw(); });
    $('#colConfirm').onclick = async () => {
      const text = $('#colText').value.trim();
      const scopeDesc = (scope === 'turma' ? 'Turma ' + (classLabel(classById(ui.classId)) || '') : 'Todos os alunos com falta do dia') +
        (ui.shiftFilter ? ' · ' + ui.shiftFilter : '') +
        (effectiveUnitId() ? ' · ' + (unitById(+effectiveUnitId())?.name || '') : '');
      try {
        const [col] = await insert('collective_justifications', [{
          date: ui.date, reason, message: text, scope: scopeDesc,
          students_count: todo.length, skipped_count: already.length,
          created_by: profile.id, created_by_name: profile.name || profile.email }]);
        await insert('guardian_events', todo.map(r => ({
          student_id: r.s.id, kind: 'justificativa', ref_type: 'falta',
          ref_id: r.a.id, ref_date: r.a.date, reason,
          message: text, source: 'escola', collective_id: col.id,
          created_by_name: profile.name || profile.email })));
        await audit('Justificativa coletiva', fmtDate(ui.date) + ' · ' + reason + ' · ' + todo.length + ' aluno(s) · ' + scopeDesc);
        closeModal(); await loadData(); renderSchool();
        toast(todo.length + ' faltoso(s) justificados pela coordenação. ✅');
      } catch (e) { toast(e.message); }
    };
  };
  draw();
}
async function undoCollective(id) {
  const col = (collectiveList() || []).find(c => c.id === id);
  if (!col || !confirm('Desfazer a justificativa coletiva de ' + fmtDate(col.date) + ' (' + col.reason + ', ' + col.students_count + ' aluno(s))? As justificativas dos responsáveis NÃO são apagadas.')) return;
  try {
    await del('guardian_events', '?collective_id=eq.' + id);
    await patch('collective_justifications', '?id=eq.' + id,
      { undone_at: new Date().toISOString(), undone_by_name: profile.name || profile.email });
    await audit('Desfez justificativa coletiva', fmtDate(col.date) + ' · ' + col.reason);
    await loadData(); renderSchool(); toast('Justificativa coletiva desfeita.');
  } catch (e) { toast(e.message); }
}

function viewFaltosos(el) {
  const rows = faltososRows(null);
  ui.faltMode = ui.faltMode || 1;
  // Professor (sem WhatsApp/famílias): só turma e aluno, sem contato.
  if (!canWhatsAppFamilies()) ui.faltMode = 1;
  const listaTexto = mode => {
    let lastClass = '';
    return rows.map(r => {
      const lbl = classLabel(r.c);
      const head = lbl !== lastClass ? (lastClass = lbl, `Turma ${lbl}\n`) : '';
      if (mode === 1) return head + `${r.s.name}`;
      if (mode === 2) return head + `${r.s.name} — Responsável: ${r.s.guardian_name || '—'} — ${r.s.guardian_phone || 'sem número'}`;
      return head + `${r.s.name} — Responsável: ${r.s.guardian_name || '—'} — Contato: ${r.s.guardian_phone || 'sem número'}`;
    }).join('\n');
  };
  const headCols = ui.faltMode === 1 ? '<th>Turma</th><th>Aluno</th>'
    : ui.faltMode === 2 ? '<th>Turma</th><th>Aluno</th><th>Responsável</th><th>Número</th>'
    : '<th>Turma</th><th>Aluno</th><th>Responsável</th><th>Contato</th><th>WhatsApp</th>';
  const colToday = (collectiveList() || []).filter(c => c.date === ui.date);
  el.innerHTML = `<div class="card"><h3>Alunos com falta de ${fmtDate(ui.date)} (${rows.length})</h3>
    ${ui.shiftFilter ? `<p class="muted">Período filtrado: <b>${esc(ui.shiftFilter)}</b> (troque em Período, no topo, para ver todos).</p>` : ''}
    ${isSecretaria() ? '<p class="imp-alert">🗂 Secretaria: <b>somente leitura</b> nos alunos com falta do dia (sem edição). Atestados e faltas justificadas ficam em 🩺 Atestados e no Portal dos responsáveis.</p>' : ''}
    ${isAdmRole() ? `<div class="imp-alert"><b>Justificativa coletiva (coordenação/ADM):</b>
      em caso de falta de transporte ou eventualidade, justifique todos os alunos com falta do dia de uma vez.
      Quem já tem justificativa do responsável é pulado.
      <br><button id="colJustify">✅ Justificar todos os alunos com falta do dia</button>
      ${!collectiveList() ? '<br><span class="muted">Falta ativar no banco: rode o SQL <b>atualizar-justificativa-coletiva.sql</b> (ou o CORRIGIR-portal-pais.sql) no Supabase → Correr.</span>' : ''}
      ${colToday.map(c => `<br>${c.undone_at ? '↩️' : '✅'} <b>${esc(c.reason)}</b>${c.message ? ' · ' + esc(c.message) : ''}
        — ${c.students_count} aluno(s)${c.skipped_count ? ', ' + c.skipped_count + ' pulado(s)' : ''} · ${esc(c.scope)}
        · por ${esc(c.created_by_name)} em ${fmtDateTime(c.created_at)}
        ${c.undone_at ? '<span class="muted">(desfeita por ' + esc(c.undone_by_name) + ' em ' + fmtDateTime(c.undone_at) + ')</span>'
          : `<button class="secondary" data-col-undo="${c.id}">Desfazer</button>`}`).join('')}
      </div>` : ''}
    <p class="muted">Escolha o modelo da lista (seleção por colunas):</p>
    <div class="chips">
      <button class="chip ${ui.faltMode===1?'on':''}" data-falt-mode="1">Lista 1 · Turma e alunos</button>
      ${canWhatsAppFamilies() ? `<button class="chip ${ui.faltMode===2?'on':''}" data-falt-mode="2">Lista 2 · Turma / aluno / responsável e número</button>
      <button class="chip ${ui.faltMode===3?'on':''}" data-falt-mode="3">Lista 3 · + botão WhatsApp com mensagem automática</button>` : '<span class="muted">Contato com famílias é só com a coordenação.</span>'}
    </div>
    <label>Lista para copiar e colar</label>
    <textarea class="copy" id="faltososTxt" readonly>${esc(listaTexto(ui.faltMode) || 'Nenhuma falta registrada nesta data.')}</textarea>
    <button id="copyFaltosos">Copiar lista</button>
    <table><tr>${headCols}</tr>
    ${rows.map(r => {
      if (ui.faltMode === 1) return `<tr><td>${esc(classLabel(r.c))}</td><td>${esc(r.s.name)}</td></tr>`;
      if (ui.faltMode === 2) return `<tr><td>${esc(classLabel(r.c))}</td><td>${esc(r.s.name)}</td>
        <td>${esc(r.s.guardian_name)}</td><td><b>${esc(r.s.guardian_phone || 'sem número')}</b></td></tr>`;
      const st = guardianStatus(r.s.id, 'falta', r.a.id, r.a.date);
      return `<tr><td>${esc(classLabel(r.c))}</td><td>${esc(r.s.name)}<br><span class="badge ${st.cls}">${esc(st.label)}</span></td>
        <td>${esc(r.s.guardian_name)}</td><td><b>${esc(r.s.guardian_phone || 'sem número')}</b></td>
        <td>${digits(r.s.guardian_phone)
          ? `<a target="_blank" href="https://wa.me/55${digits(r.s.guardian_phone)}?text=${encodeURIComponent(msgFalta(r.s, r.c))}"><button>WhatsApp — confirmar e enviar</button></a>`
          : '<span class="muted">sem número</span>'}
        <button class="secondary" data-msg="${r.s.id}">Copiar mensagem</button></td></tr>`;
    }).join('') || `<tr><td colspan="5">Nenhuma falta registrada nesta data.</td></tr>`}
    </table></div>`;
  const cj = $('#colJustify'); if (cj) cj.onclick = collectiveJustifyModal;
  el.querySelectorAll('[data-col-undo]').forEach(b => b.onclick = () => undoCollective(+b.dataset.colUndo));
  el.querySelectorAll('[data-falt-mode]').forEach(b => b.onclick = () => { ui.faltMode = +b.dataset.faltMode; viewFaltosos(el); });
  $('#copyFaltosos').onclick = () => copyText($('#faltososTxt').value);
  el.querySelectorAll('[data-msg]').forEach(b => b.onclick = () => {
    const r = rows.find(x => x.s.id === +b.dataset.msg); copyText(msgFalta(r.s, r.c));
  });
}

function printAlertaFaltas(rows, from, to) {
  const body = rows.map(r => {
    const sc = studentClass(r.s.id);
    return `<div class="warn"><p><b>${esc(r.s.name)}</b> · Turma ${esc(classLabel(sc.c) || '—')} · Nº ${sc.call === 999 ? '—' : sc.call} · Matrícula ${esc(r.s.enrollment || '')}</p>
    <p>Responsável: ${esc(r.s.guardian_name || '')} · Telefone: ${esc(r.s.guardian_phone || '')}</p>
    <p>Período: ${fmtDate(from)} a ${fmtDate(to)} · <b>${r.n} dia(s) de falta</b> (${r.justified} justificada(s), ${r.unjustified} não justificada(s)) ·
    <b>${r.missedLessons} aula(s) perdida(s)</b> · Frequência: <b>${r.freq.pct == null ? '—' : r.freq.pct.toFixed(1) + '%'}</b>
    (${r.freq.present} de ${r.freq.total} aulas)</p>
    <p>Dias: ${r.abs.map(a => fmtDate(a.date) + ' (' + lessonsOnDate(r.s.id, a.date) + ' aulas)').join(', ')}</p>
    <p><b>${esc(shortAbsenceNote(r.s))}</b></p>
    <p>${esc(legalAbsenceText(r.s, from, to))}</p>
    <p class="sign">Assinatura do responsável: ______________________________________</p></div>`;
  }).join('');
  const win = window.open('', '_blank');
  win.document.write(`<html><head><title>Alerta de faltas</title><style>
    body{font-family:Arial,sans-serif;margin:32px;color:#111} h1{font-size:20px}
    .warn{border:1px solid #999;border-radius:8px;padding:12px 16px;margin:12px 0;page-break-inside:avoid} p{margin:4px 0} .sign{margin-top:28px}
    </style></head><body>${printBrandHeader('Alerta de faltas', 'Período ' + fmtDate(from) + ' a ' + fmtDate(to))}
    <p>${esc(FREQ_RULE)}</p>${body || '<p>Nenhum aluno no filtro.</p>'}
    <script>window.onload=()=>window.print()<\/script></body></html>`);
  win.document.close();
}
/* Listagem do Alerta de Faltas por período/turma (imprimível/copiável):
   faltas, justificadas, acompanhamentos, notificações/mediações e Conselho/Rede. */
function printAlertaListagem(rows, from, to, filtroLabel) {
  const tot = rows.reduce((x, r) => ({ n: x.n + r.n, just: x.just + r.justified,
    unjust: x.unjust + r.unjustified, lessons: x.lessons + r.missedLessons,
    acomp: x.acomp + r.acomp, warn: x.warn + r.warnCount,
    conselho: x.conselho + (r.referral ? 1 : 0) }),
    { n: 0, just: 0, unjust: 0, lessons: 0, acomp: 0, warn: 0, conselho: 0 });
  const body = rows.map(r => { const sc = studentClass(r.s.id); return `<tr>
    <td>${esc(classLabel(sc.c) || '—')}</td><td>${sc.call === 999 ? '' : sc.call}</td>
    <td>${esc(r.s.name)}</td><td><b>${r.n}</b></td><td>${r.missedLessons}</td>
    <td>${r.justified}</td><td>${r.unjustified}</td>
    <td>${r.freq.pct == null ? '—' : r.freq.pct.toFixed(1) + '%'}</td>
    <td>${r.acomp}${r.busca ? `<br><small>(${r.followCount} acomp. + ${r.busca} busca ativa)</small>` : ''}</td>
    <td>${r.warnCount}</td>
    <td>${r.referral ? 'Sim — ' + esc((typeof PROTECTION_STATUS !== 'undefined' && PROTECTION_STATUS[r.referral.status]) || r.referral.status) : (isAdmRole() ? 'Não' : '—')}</td></tr>`; }).join('');
  const win = window.open('', '_blank');
  if (!win) return toast('Permita pop-ups para imprimir a listagem.');
  win.document.write(`<html><head><title>Alerta de faltas — listagem</title><style>
    @page{size:landscape} body{font-family:Arial,sans-serif;margin:24px;color:#111}
    h1{font-size:19px;margin:0 0 4px} p{margin:3px 0}
    table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:12px}
    th,td{border:1px solid #bbb;padding:5px 6px;text-align:left;vertical-align:top}
    th{background:#eef4f1} tfoot td{font-weight:bold;background:#f7faf8}
    </style></head><body>
    ${printBrandHeader('Alerta de faltas — listagem')}
    <p>Período: <b>${fmtDate(from)} a ${fmtDate(to)}</b> · ${esc(filtroLabel)} · ${rows.length} aluno(s)</p>
    <p><small>${esc(FREQ_RULE)} Acompanhamentos = registros do professor + busca ativa/retorno no período.
    Conselho/Rede de Proteção = encaminhamento registrado (status mais recente).</small></p>
    <table><thead><tr><th>Turma</th><th>Nº</th><th>Aluno</th><th>Faltas (dias)</th>
    <th>Aulas perdidas</th><th>Justificadas</th><th>Não justificadas</th><th>Frequência</th>
    <th>Acompanhamentos</th><th>Notificações / Mediações</th><th>Conselho Tutelar / Rede de Proteção</th></tr></thead>
    <tbody>${body || '<tr><td colspan="11">Nenhum aluno nesse filtro.</td></tr>'}</tbody>
    <tfoot><tr><td colspan="3">Totais (${rows.length} aluno(s))</td><td>${tot.n}</td>
    <td>${tot.lessons}</td><td>${tot.just}</td><td>${tot.unjust}</td><td></td>
    <td>${tot.acomp}</td><td>${tot.warn}</td><td>${tot.conselho} encaminhado(s)</td></tr></tfoot></table>
    <script>window.onload=()=>window.print()<\/script></body></html>`);
  win.document.close();
}
function viewAlerta(el) {
  const from = ui.alertFrom || (ui.year + '-01-01'), to = ui.alertTo || todayISO();
  const inPeriod = d => d && String(d).slice(0, 10) >= from && String(d).slice(0, 10) <= to;
  const yearClasses = sortClasses(state.classes.filter(c => c.year === ui.year &&
    classInUnit(c) && !isSpecial(c) &&
    (!ui.shiftFilter || shiftLabel(c) === ui.shiftFilter)));
  if (ui.alertClassId && !yearClasses.some(c => String(c.id) === String(ui.alertClassId)))
    ui.alertClassId = '';
  const rows = state.students.filter(s => studentInUnit(s.id)).map(s => {
    const abs = absencesOf(s.id).filter(a => a.date >= from && a.date <= to)
      .sort((a, b) => a.date.localeCompare(b.date));
    const justified = abs.filter(a => state.events.some(e => e.student_id === s.id &&
      e.kind === 'justificativa' && e.ref_type === 'falta' && (e.ref_id === a.id || e.ref_date === a.date))).length;
    const freq = frequencyOf(s.id, from, to);
    const missedLessons = abs.reduce((x, a) => x + lessonsOnDate(s.id, a.date), 0);
    // Acompanhamentos no período: professor (student_followups) + busca ativa/retorno.
    const followCount = (Array.isArray(state.followups) ? state.followups : [])
      .filter(f => f.student_id === s.id && inPeriod(f.date || f.created_at)).length;
    const busca = (Array.isArray(state.activeSearch) ? state.activeSearch : [])
      .filter(r => r.student_id === s.id && inPeriod(r.date || r.created_at)).length;
    const warnCount = state.warnings.filter(w => w.student_id === s.id && inPeriod(w.date)).length;
    // Conselho Tutelar / Rede de Proteção: encaminhamento mais recente do aluno
    // (só coordenação/ADM carrega essa lista; professor vê "—").
    const referral = (Array.isArray(state.protectionReferrals) ? state.protectionReferrals : [])
      .filter(r => r.student_id === s.id)
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] || null;
    return { s, abs, n: abs.length, justified, unjustified: abs.length - justified, freq,
      missedLessons, followCount, busca, acomp: followCount + busca, warnCount, referral };
  }).filter(r => r.n >= ui.alertMin &&
      (!ui.shiftFilter || shiftLabel(studentClass(r.s.id).c) === ui.shiftFilter) &&
      (!ui.alertClassId || String(studentClass(r.s.id).c?.id || '') === String(ui.alertClassId)));
  const byTurma = byClassThenCall(r => r.s);
  if (ui.alertSort === 'faltas') rows.sort((a, b) => b.n - a.n || b.unjustified - a.unjustified || byTurma(a, b));
  else if (ui.alertSort === 'faltas-asc') rows.sort((a, b) => a.n - b.n || byTurma(a, b));
  else if (ui.alertSort === 'nome') rows.sort((a, b) => a.s.name.localeCompare(b.s.name));
  else rows.sort(byTurma);
  const turmaLabel = ui.alertClassId
    ? 'Turma ' + classLabel(classById(+ui.alertClassId)) : 'Todas as turmas';
  const filtroLabel = turmaLabel +
    (ui.shiftFilter ? ' · ' + ui.shiftFilter : '') +
    (effectiveUnitId() ? ' · ' + (unitById(+effectiveUnitId())?.name || '') : '') +
    ' · ' + ui.alertMin + ' falta(s) ou mais';
  const totAcomp = rows.reduce((x, r) => x + r.acomp, 0);
  const totConselho = rows.filter(r => r.referral).length;
  el.innerHTML = `<div class="card"><h3>Alerta de faltas</h3>
    <div class="row">
      <label>Período — de <input type="date" id="alertFrom" value="${from}"></label>
      <label>até <input type="date" id="alertTo" value="${to}"></label>
      <label>Mês inteiro (ex.: novembro) <input type="month" id="alertMonth" value="${esc(ui.alertMonth || '')}"></label>
      <button class="secondary" id="alertMonthGo">Usar o mês</button>
    </div>
    <div class="row">
      <label>Turma <select id="alertClass">
        <option value="">Todas as turmas</option>
        ${yearClasses.map(c => `<option value="${c.id}" ${String(ui.alertClassId) === String(c.id) ? 'selected' : ''}>${esc(classLabel(c))} ${esc(c.grade || '')}</option>`).join('')}
      </select></label>
      <label>Quantidade de faltas (pelo menos) <input type="number" id="alertMin" min="1" value="${ui.alertMin}"></label>
      <label>Ordenar por <select id="alertSort">
        <option value="turma" ${ui.alertSort === 'turma' ? 'selected' : ''}>Turma e nº de chamada</option>
        <option value="faltas" ${ui.alertSort === 'faltas' ? 'selected' : ''}>Mais faltas primeiro</option>
        <option value="faltas-asc" ${ui.alertSort === 'faltas-asc' ? 'selected' : ''}>Menos faltas primeiro</option>
        <option value="nome" ${ui.alertSort === 'nome' ? 'selected' : ''}>Nome do aluno</option>
      </select></label>
      <button id="alertGo">Aplicar</button>
    </div>
    <div class="row">
      <button id="alertPrintList">🖨 Imprimir listagem (período/turma)</button>
      <button class="secondary" id="alertCopyList">Copiar listagem</button>
      <button class="secondary" id="alertPrintAll">🖨 Imprimir alerta individual (lista)</button>
    </div>
    <p class="muted">${rows.length} aluno(s) com ${ui.alertMin} falta(s) ou mais entre ${fmtDate(from)} e ${fmtDate(to)} · ${esc(filtroLabel)}.
    No período: <b>${totAcomp} acompanhamento(s)</b> (professor + busca ativa)${isAdmRole() ? ' · <b>' + totConselho + '</b> já encaminhado(s) ao Conselho Tutelar/Rede de Proteção' : ''}.
    Período do dia (matutino/vespertino/noturno) e unidade são os filtros do topo.
    ${esc(FREQ_RULE)} O aviso legal (ECA arts. 55 e 56; LDB 75%) vai na impressão individual, no WhatsApp e no portal dos pais.</p>
    <div class="imp-scroll"><table class="alert-table"><tr><th>Turma</th><th>Nº</th><th>Aluno</th>
    <th><a href="#" id="alertSortFaltas" title="Ordenar por faltas">Dias faltados ↕</a></th><th>Aulas perdidas</th><th>Frequência</th>
    <th>Justificadas</th><th>Não justificadas</th><th>Acompanhamentos</th><th>Notificações / Mediações</th>
    <th>Conselho / Rede de Proteção</th><th>Dias</th><th>Responsável / telefone</th><th>Ações</th></tr>
    ${rows.map(r => { const sc = studentClass(r.s.id); return `<tr><td>${esc(classLabel(sc.c) || '')}</td><td>${sc.call === 999 ? '' : sc.call}</td>
      <td><a href="#" data-ficha="${r.s.id}">${esc(r.s.name)}</a></td><td><b>${r.n}</b></td><td><b>${r.missedLessons}</b></td>
      <td>${r.freq.pct == null ? '—' : '<b>' + r.freq.pct.toFixed(1) + '%</b>'}<br><span class="muted">${r.freq.present}/${r.freq.total} aulas</span>
      ${(() => { const mf = monthFrequency(r.s.id);
        return `<br><span class="badge ${mf.pct != null && mf.pct < 75 ? 'vermelha' : 'info'}">mês: ${mf.pct == null ? '—' : mf.pct.toFixed(1) + '%'}</span>`; })()}</td>
      <td>${r.justified}</td><td>${r.unjustified}</td>
      <td><b>${r.acomp}</b>${r.busca ? `<br><span class="muted">${r.followCount} acomp. + ${r.busca} busca ativa</span>` : ''}</td>
      <td>${r.warnCount}</td>
      <td>${r.referral
        ? '<span class="badge laranja">Sim</span><br><span class="muted">' +
          esc((typeof PROTECTION_STATUS !== 'undefined' && PROTECTION_STATUS[r.referral.status]) || r.referral.status) + '</span>'
        : (isAdmRole() ? '<span class="muted">Não</span>' : '<span class="muted" title="Só coordenação/ADM vê">—</span>')}</td>
      <td>${r.abs.map(a => fmtDate(a.date)).join(', ')}</td>
      <td>${esc(r.s.guardian_name)}<br><b>${esc(r.s.guardian_phone || 'sem telefone')}</b></td>
      <td><button class="secondary" data-alert-print="${r.s.id}">🖨 Imprimir</button>
      <button class="secondary" data-alert-copy="${r.s.id}">Copiar aviso</button>
      <button class="secondary" data-alert-short="${r.s.id}">✂ Bilhete curto</button>
      ${canWhatsAppFamilies() && digits(r.s.guardian_phone) ? `<a target="_blank" href="https://wa.me/55${digits(r.s.guardian_phone)}?text=${encodeURIComponent(withPortalLink(shortAbsenceNote(r.s)))}"><button class="secondary">WhatsApp (bilhete curto)</button></a>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="14">Ninguém nesse filtro.</td></tr>'}
    </table></div></div>`;
  const applyFilters = () => {
    ui.alertFrom = $('#alertFrom').value; ui.alertTo = $('#alertTo').value;
    ui.alertClassId = $('#alertClass').value; ui.alertSort = $('#alertSort').value;
    ui.alertMin = Math.max(1, +$('#alertMin').value || 1); renderSchool();
  };
  $('#alertGo').onclick = applyFilters;
  $('#alertClass').onchange = applyFilters;
  $('#alertSort').onchange = applyFilters;
  $('#alertMonthGo').onclick = () => {
    const m = $('#alertMonth').value;
    if (!/^\d{4}-\d{2}$/.test(m)) return toast('Escolha o mês (ex.: novembro) e clique em Usar o mês.');
    const [y, mo] = m.split('-').map(Number);
    const last = new Date(y, mo, 0).getDate();
    ui.alertMonth = m;
    ui.alertFrom = m + '-01';
    ui.alertTo = m + '-' + String(last).padStart(2, '0');
    ui.alertClassId = $('#alertClass').value; ui.alertSort = $('#alertSort').value;
    ui.alertMin = Math.max(1, +$('#alertMin').value || 1);
    renderSchool();
  };
  $('#alertSortFaltas').onclick = e => { e.preventDefault();
    ui.alertSort = ui.alertSort === 'faltas' ? 'faltas-asc' : 'faltas'; renderSchool(); };
  $('#alertPrintList').onclick = () => printAlertaListagem(rows, from, to, filtroLabel);
  $('#alertCopyList').onclick = () => copyText(
    `ALERTA DE FALTAS — LISTAGEM · ${BRAND_FULL}\nEscola: ${state.settings.school_name || '—'}\n` +
    `Período: ${fmtDate(from)} a ${fmtDate(to)} · ${filtroLabel} · ${rows.length} aluno(s)\n\n` +
    rows.map(r => { const sc = studentClass(r.s.id);
      return `${classLabel(sc.c) || '—'} · ${r.s.name} — ${r.n} falta(s), ${r.missedLessons} aula(s) perdida(s), ` +
        `${r.justified} justificada(s), ${r.unjustified} não justificada(s), ` +
        `frequência ${r.freq.pct == null ? '—' : r.freq.pct.toFixed(1) + '%'}, ` +
        `${r.acomp} acompanhamento(s), ${r.warnCount} notificação/mediação(s), ` +
        `Conselho/Rede de Proteção: ${r.referral ? 'sim (' + ((typeof PROTECTION_STATUS !== 'undefined' && PROTECTION_STATUS[r.referral.status]) || r.referral.status) + ')' : (isAdmRole() ? 'não' : '—')}`;
    }).join('\n'));
  $('#alertPrintAll').onclick = () => printAlertaFaltas(rows, from, to);
  el.querySelectorAll('[data-alert-print]').forEach(b => b.onclick = () =>
    printAlertaFaltas(rows.filter(r => r.s.id === +b.dataset.alertPrint), from, to));
  el.querySelectorAll('[data-alert-copy]').forEach(b => b.onclick = () =>
    copyText(withPortalLink(legalAbsenceText(studentById(+b.dataset.alertCopy), from, to))));
  el.querySelectorAll('[data-alert-short]').forEach(b => b.onclick = () =>
    copyText(withPortalLink(shortAbsenceNote(studentById(+b.dataset.alertShort)))));
  el.querySelectorAll('[data-ficha]').forEach(a => a.onclick = e => { e.preventDefault(); fichaModal(+a.dataset.ficha); });
}

const EXAM_AREAS = ['Linguagens','Matemática','Ciências da Natureza','Ciências Humanas','Prova externa','Eletivas','Outra prova'];
function msgProva(s, p) {
  return withPortalLink(`Olá, ${s.guardian_name || 'responsável'}! Aqui é da ${state.settings.school_name || 'escola'}. ` +
    `ALERTA DE PROVA: ${s.name}, da turma ${classLabel(classById(p.class_id) || studentClass(s.id).c)}, faltou no dia ${fmtDate(p.date)}, dia de ${p.title}. ` +
    `Pedimos que justifique a falta pelo telefone ${state.settings.school_phone || 'da escola'}, para verificarmos a segunda chamada. Obrigado!`);
}
function viewProvas(el) {
  const provas = state.calendar.filter(c => c.type === 'prova')
    .sort((a, b) => b.date.localeCompare(a.date) || cmpClass(classById(a.class_id), classById(b.class_id)));
  const yearClasses = sortClasses(state.classes.filter(c => c.year === ui.year));
  el.innerHTML = `
  ${isAdmRole() ? `<div class="card"><h3>Marcar prova</h3>
    <p class="muted">ADM/coordenação marca o dia e a turma. As faltas daquela turma naquele dia aparecem aqui embaixo com <b>alerta de prova</b>, automaticamente.</p>
    <div class="row">
      <label>Data <input type="date" id="pDate" value="${ui.date}"></label>
      <label>Turma <select id="pClass"><option value="">Todas as turmas</option>
        ${yearClasses.map(c => `<option value="${c.id}" ${c.id === ui.classId ? 'selected' : ''}>${esc(classLabel(c))}</option>`).join('')}</select></label>
    </div>
    <label>Área / tópico da prova — clique</label>
    <div class="chips">${EXAM_AREAS.map(a => `<button type="button" class="chip" data-area="${esc(a)}">${esc(a)}</button>`).join('')}</div>
    <label>Detalhe (opcional)</label><input id="pSubject" placeholder="Ex.: Português, História, SAEB, simulado externo…">
    <button id="pSave">Salvar prova</button></div>` : ''}
  <div class="card"><h3>Provas e faltas com alerta</h3>
    ${provas.map(p => {
      const abs = state.attendance.filter(a => a.date === p.date && a.status === 'falta' &&
        (!p.class_id || a.class_id === p.class_id))
        .map(a => ({ a, s: studentById(a.student_id), c: classById(a.class_id) })).filter(r => r.s)
        .sort(byClassThenCall(r => r.s, r => r.c));
      return `<h4>${fmtDate(p.date)} — ${esc(p.title)} ${p.class_id ? '· Turma ' + esc(classLabel(classById(p.class_id))) : '· Todas as turmas'}
        ${isAdmRole() ? `<button class="secondary" data-prova-del="${p.id}">Excluir prova</button>` : ''}</h4>
      ${abs.length ? `<table><tr><th>Turma</th><th>Nº</th><th>Aluno</th><th>Alerta</th><th>Responsável / telefone</th><th>Texto automático</th></tr>
        ${abs.map(r => { const sc = studentClass(r.s.id); return `<tr><td>${esc(classLabel(r.c))}</td><td>${sc.call === 999 ? '' : sc.call}</td>
          <td>${esc(r.s.name)}</td><td><span class="badge vermelha">⚠ FALTOU NA PROVA</span></td>
          <td>${esc(r.s.guardian_name)}<br><b>${esc(r.s.guardian_phone || 'sem telefone')}</b></td>
          <td><button class="secondary" data-prova-msg="${p.id}:${r.s.id}">Copiar texto</button>
          ${canWhatsAppFamilies() && digits(r.s.guardian_phone) ? `<a target="_blank" href="https://wa.me/55${digits(r.s.guardian_phone)}?text=${encodeURIComponent(msgProva(r.s, p))}"><button class="secondary">WhatsApp</button></a>` : ''}</td></tr>`; }).join('')}
        </table>` : '<p class="muted">Nenhuma falta nesta prova. 🎉</p>'}`;
    }).join('') || '<p class="muted">Nenhuma prova marcada ainda.</p>'}
  </div>`;
  if (isAdmRole()) {
    let area = '';
    el.querySelectorAll('[data-area]').forEach(ch => ch.onclick = () => {
      el.querySelectorAll('[data-area]').forEach(x => x.classList.remove('on'));
      ch.classList.add('on'); area = ch.dataset.area;
    });
    $('#pSave').onclick = async () => {
      if (!area) return toast('Clique na área/tópico da prova.');
      const detail = $('#pSubject').value.trim();
      try {
        await insert('calendar_events', [{ date: $('#pDate').value, type: 'prova',
          title: area === 'Prova externa' ? 'Prova externa' + (detail ? ' — ' + detail : '') : 'Prova de ' + area + (detail ? ' (' + detail + ')' : ''),
          subject: detail || area, class_id: $('#pClass').value ? +$('#pClass').value : null }]);
        await audit('Marcou prova', area + ' em ' + $('#pDate').value);
        await loadData(); renderSchool(); toast('Prova marcada. As faltas da turma já aparecem com alerta.');
      } catch (e) { toast(e.message); }
    };
    el.querySelectorAll('[data-prova-del]').forEach(b => b.onclick = async () => {
      await del('calendar_events', '?id=eq.' + b.dataset.provaDel); await loadData(); renderSchool();
    });
  }
  el.querySelectorAll('[data-prova-msg]').forEach(b => b.onclick = () => {
    const [pid, sid] = b.dataset.provaMsg.split(':').map(Number);
    copyText(msgProva(studentById(sid), provas.find(p => p.id === pid)));
  });
}

const SEVERITY = { amarela: '🟡 Leve', laranja: '🟠 Média', vermelha: '🔴 Grave' };
const OCCURRENCES = {
  'Convivência e respeito': ['Xingamentos','Bullying','Desrespeito a colega','Desrespeito ao professor/funcionário','Agressão física','Ameaça','Exclusão / isolamento de colega','Apelidos ofensivos'],
  'Sala de aula': ['Uso de celular em aula','Bagunça / perturbação da aula','Conversas paralelas constantes','Saiu da sala sem permissão','Dormiu em aula','Não fez as atividades','Não trouxe o material','Colou na prova'],
  'Pontualidade e frequência': ['Chegou atrasado(a)','Atrasos repetidos','Fugiu da aula / matou aula','Saiu mais cedo sem autorização'],
  'Uniforme e apresentação': ['Sem uniforme','Uniforme incompleto','Boné / capuz em sala','Vestimenta inadequada'],
  'Patrimônio e espaço escolar': ['Dano ao patrimônio','Rabiscou carteira/parede','Lixo fora do lugar','Uso indevido do banheiro','Correu no corredor / pátio'],
  'Segurança e regras': ['Trouxe objeto proibido','Vape / cigarro','Bebida alcoólica','Briga no pátio','Saiu da escola sem autorização'],
  'Outros': ['Outra ocorrência (descrever abaixo)'],
};
function msgAdvertencia(s, w) {
  return withPortalLink(`Olá, ${s.guardian_name || 'responsável'}! Aqui é da ${state.settings.school_name || 'escola'}. ` +
    `Comunicamos uma ocorrência disciplinar envolvendo ${s.name}, da turma ${classLabel(classById(w.class_id) || studentClass(s.id).c)}, em ${fmtDate(w.date)}: ${w.occurrence}. ` +
    `Gravidade: ${SEVERITY[w.severity]}. ${w.measure ? 'Detalhe/medida: ' + w.measure + '. ' : ''}` +
    (w.summon_guardian ? `CONVOCAÇÃO: pedimos que o responsável compareça à escola${w.summon_message ? ' — ' + w.summon_message : ''}. ` : '') +
    `A notificação/mediação já está visível no portal do responsável — pedimos que acesse, confirme ciência e, se necessário, entre em contato pelo telefone ${state.settings.school_phone || 'da escola'}. Obrigado!`, 'Acompanhe e confirme ciência');
}

const warningsByClass = () => {
  const groups = new Map();
  state.warnings.filter(w => classInUnit(classById(w.class_id))).sort((a,b)=>cmpClass(classById(a.class_id),classById(b.class_id))
    || studentClass(a.student_id).call-studentClass(b.student_id).call
    || String(b.date).localeCompare(String(a.date)))
    .forEach(w => { const k = w.class_id || studentClass(w.student_id).c?.id || 0;
      if (!groups.has(k)) groups.set(k, []); groups.get(k).push(w); });
  return [...groups.entries()].sort((a,b)=>cmpClass(classById(a[0]),classById(b[0])));
};
function printWarnings(onlyId) {
  const groups = warningsByClass().map(([cid, ws]) => [cid, onlyId ? ws.filter(w => w.id === onlyId) : ws])
    .filter(([, ws]) => ws.length);
  const body = groups.map(([cid, ws]) => `<h2>Turma ${esc(classLabel(classById(cid)) || '—')} (${ws.length} notificação/mediação(s))</h2>
    ${ws.map(w => { const st = studentById(w.student_id); const sc = studentClass(w.student_id);
      return `<div class="warn"><p><b>${esc(st?.name || '')}</b> · Turma ${esc(classLabel(classById(cid)))} · Nº ${sc.call === 999 ? '—' : sc.call} · ${fmtDate(w.date)} · ${SEVERITY[w.severity]}</p>
      <p>Ocorrência: ${esc(w.occurrence)}</p>${w.measure ? `<p>Detalhe/medida: ${esc(w.measure)}</p>` : ''}
      <p>Responsável: ${esc(st?.guardian_name || '')} · Telefone: ${esc(st?.guardian_phone || '')}</p>
      <p>Registrado por: ${esc(w.created_by || 'escola')}</p>
      <p class="sign">Assinatura do responsável: ______________________________________</p></div>`; }).join('')}`).join('');
  const win = window.open('', '_blank');
  win.document.write(`<html><head><title>Notificações / Mediações</title><style>
    body{font-family:Arial,sans-serif;margin:32px;color:#111} h1{font-size:20px} h2{font-size:16px;margin-top:28px;border-bottom:2px solid #0b5d4e;padding-bottom:4px}
    .warn{border:1px solid #999;border-radius:8px;padding:12px 16px;margin:12px 0;page-break-inside:avoid} p{margin:4px 0} .sign{margin-top:28px}
    </style></head><body>${printBrandHeader('Notificações / Mediações')}${body || '<p>Nenhuma notificação/mediação.</p>'}
    <script>window.onload=()=>window.print()<\/script></body></html>`);
  win.document.close();
}
// Secretaria: notificações/mediações do dia com quem aplicou (login), data/hora.
function printWarningsDay(list) {
  const win = window.open('', '_blank');
  if (!win) return toast('Permita pop-ups para imprimir.');
  win.document.write(`<html><head><title>Notificações / Mediações do dia</title><style>
    body{font-family:Arial,sans-serif;margin:28px;color:#111}
    table{width:100%;border-collapse:collapse;font-size:13px}
    th,td{border:1px solid #bbb;padding:6px;text-align:left;vertical-align:top}
    th{background:#eef4f1}</style></head><body>
    ${printBrandHeader('Notificações / Mediações do dia — ' + fmtDate(ui.date))}
    <table><tr><th>Aluno</th><th>Turma</th><th>Ocorrência</th><th>Gravidade</th>
    <th>Aplicada por (login)</th><th>Data e horário</th><th>Convocação</th></tr>
    ${list.map(w => { const st = studentById(w.student_id); return `<tr>
      <td><b>${esc(st?.name || '')}</b></td>
      <td>${esc(classLabel(classById(w.class_id) || studentClass(w.student_id).c) || '—')}</td>
      <td>${esc(w.occurrence)}${w.measure ? '<br><small>' + esc(w.measure) + '</small>' : ''}</td>
      <td>${SEVERITY[w.severity] || w.severity}</td>
      <td>${esc(w.created_by || 'escola')}</td>
      <td>${fmtDateTime(w.created_at) || fmtDate(w.date)}</td>
      <td>${w.summon_guardian ? 'SIM — responsável convocado' : 'Não'}</td></tr>`; }).join('')
      || '<tr><td colspan="7">Nenhuma notificação/mediação hoje.</td></tr>'}
    </table><script>window.onload=()=>window.print()<\/script></body></html>`);
  win.document.close();
}
// Coordenação: aviso simples (muitos na mesma página, assinatura do
// aluno) + comunicado de ciente destacável p/ secretaria cortar e
// juntar com a detalhada na pasta do aluno.
function printWarningsSimple(list) {
  const win = window.open('', '_blank');
  if (!win) return toast('Permita pop-ups para imprimir.');
  const slip = w => { const st = studentById(w.student_id);
    const cls = classLabel(classById(w.class_id) || studentClass(w.student_id).c);
    return `<div class="slip"><b>AVISO DE ADVERTÊNCIA</b> · ${esc(state.settings.school_name || 'Escola')}
      <br>Aluno(a): <b>${esc(st?.name || '')}</b> · Turma ${esc(cls || '—')} · ${fmtDate(w.date)}
      <br>Ocorrência: ${esc(w.occurrence)} · ${SEVERITY[w.severity] || ''}
      ${w.summon_guardian ? '<br><b>CONVOCAÇÃO do responsável à escola.</b>' : ''}
      <br><br>Assinatura do aluno: ________________________________
      <div class="cut">✂ - - - - - - - - - - - - - - - - - - - - - - - - - - - - -</div>
      <b>COMUNICADO DE CIENTE</b> · ${esc(st?.name || '')} · Turma ${esc(cls || '—')} · ${fmtDate(w.date)}
      <br>Declaro ciente da notificação/mediação registrada (${esc(w.occurrence)}).
      <br><br>Assinatura do responsável: ________________________ Data: ____/____/____
      <br><small>Secretaria: cortar e juntar com a notificação/mediação detalhada na pasta do aluno.</small></div>`; };
  win.document.write(`<html><head><title>Avisos de notificação/mediação</title><style>
    body{font-family:Arial,sans-serif;margin:18px;color:#111;font-size:12.5px}
    .slip{border:1.5px dashed #888;border-radius:8px;padding:10px 12px;margin:0 0 12px;page-break-inside:avoid}
    .cut{color:#888;margin:8px 0 4px}</style></head><body>
    ${printBrandHeader('Avisos de notificação/mediação (simples) + ciente')}
    ${list.map(slip).join('') || '<p>Nenhuma notificação/mediação.</p>'}
    <script>window.onload=()=>window.print()<\/script></body></html>`);
  win.document.close();
}
function viewAdvertencias(el) {
  const students = ui.classId ? classStudents(ui.classId) : [];
  const todayWarns = state.warnings.filter(w => w.date === ui.date && inGlobalShift(classById(w.class_id)));
  el.innerHTML = `${isSecretaria() ? `<div class="card"><h3>🗂 Notificações / Mediações do dia — secretaria (${todayWarns.length})</h3>
    <p class="muted">Com o nome de quem aplicou (login), data e horário. Imprima para a pasta do aluno.</p>
    <button id="wPrintDay">🖨 Imprimir notificações/mediações do dia</button>
    <table><tr><th>Aluno</th><th>Turma</th><th>Ocorrência</th><th>Aplicada por</th><th>Data/horário</th></tr>
    ${todayWarns.map(w => `<tr><td><b>${esc(studentById(w.student_id)?.name || '')}</b></td>
      <td>${esc(classLabel(classById(w.class_id) || studentClass(w.student_id).c) || '—')}</td>
      <td>${esc(w.occurrence)}</td><td>${esc(w.created_by || 'escola')}</td>
      <td>${fmtDateTime(w.created_at) || fmtDate(w.date)}</td></tr>`).join('')
      || '<tr><td colspan="5">Nenhuma notificação/mediação hoje.</td></tr>'}</table></div>` : ''}
  ${isSecretaria() ? '' : `<div class="card"><h3>Nova notificação/mediação</h3>
    <label>Aluno (turma selecionada)</label>
    <select id="wStudent">${students.map(s => `<option value="${s.id}">${s.call_number ?? ''} — ${esc(s.name)}${s.originClass ? ' (' + esc(s.originClass.name) + ')' : ''}</option>`).join('')}</select>
    <label>Ocorrência — clique nos pontos (pode marcar vários)</label>
    ${Object.entries(OCCURRENCES).map(([cat, items]) => `<p class="occ-cat">${esc(cat)}</p>
      <div class="chips">${items.map(i => `<button type="button" class="chip" data-occ="${esc(i)}">${esc(i)}</button>`).join('')}</div>`).join('')}
    <label>Detalhe da ocorrência (opcional)</label><input id="wDetail" placeholder="Ex.: xingou colega no recreio, terceira vez na semana">
    <label>Medida / observação</label><input id="wMeasure" placeholder="Ex.: notificação/mediação verbal, conversa com responsável">
    <label>Gravidade</label>
    <select id="wSev"><option value="amarela">🟡 Amarela — leve</option>
      <option value="laranja">🟠 Laranja — média</option><option value="vermelha">🔴 Vermelha — grave</option></select>
    <label class="checkline"><input type="checkbox" id="wSummon">
      📣 <b>Convocação</b> — chamar o responsável à escola (vai na mensagem e cria alerta no app do responsável)</label>
    <label>Texto da convocação (opcional)</label>
    <input id="wSummonMsg" placeholder="Ex.: comparecer amanhã às 8h na coordenação">
    <button id="wSave">Registrar notificação/mediação</button></div>`}
  <div class="card"><h3>Notificações / Mediações registradas (${state.warnings.length})</h3>
    <button id="wPrintAll">🖨 Imprimir todas (por turma)</button>
    <button class="secondary" id="wPrintDay2">🖨 Notificações / Mediações do dia (secretaria)</button>
    ${isAdmRole() ? `<button class="secondary" id="wPrintSimple">✂ Avisos simples + ciente (muitos por página)</button>
    <button class="secondary" id="wPrintSimpleDay">✂ Avisos simples de hoje</button>` : ''}
    ${warningsByClass().map(([cid, ws]) => `<h4>Turma ${esc(classLabel(classById(cid)) || '—')} (${ws.length})</h4>
    <table><tr><th>Data</th><th>Nº</th><th>Aluno</th><th>Ocorrência</th><th>Etiqueta</th><th>Responsável / telefone</th><th>Retorno</th><th>Ações</th></tr>
    ${ws.map(w => { const s = studentById(w.student_id); if (!s) return '';
      const st = guardianStatus(s.id, 'advertencia', w.id, w.date); const sc = studentClass(s.id);
      return `<tr><td>${fmtDate(w.date)}</td><td>${sc.call === 999 ? '' : sc.call}</td><td><a href="#" data-hist="${s.id}">${esc(s.name)}</a></td><td>${esc(w.occurrence)}<br><span class="muted">${esc(w.measure)}</span></td>
      <td><span class="badge ${w.severity}">${SEVERITY[w.severity]}</span>
      ${w.summon_guardian ? '<br><span class="badge vermelha">📣 CONVOCAÇÃO</span>' : ''}</td>
      <td>${esc(s.guardian_name)}<br><b>${esc(s.guardian_phone || 'sem telefone')}</b></td>
      <td><span class="badge ${st.cls}">${esc(st.label)}</span></td>
      <td><button class="secondary" data-print-warn="${w.id}">🖨 Imprimir</button>
      ${isAdmRole() ? `<button class="secondary" data-edit-warn="${w.id}">✏️ Editar</button>
      <button class="danger" data-del-warn="${w.id}">🗑 Excluir</button>` : ''}
      <button class="secondary" data-bilhete="${w.id}">Copiar texto</button>
      ${canWhatsAppFamilies() && digits(s.guardian_phone) ? `<a target="_blank" href="https://wa.me/55${digits(s.guardian_phone)}?text=${encodeURIComponent(msgAdvertencia(s, w))}"><button class="secondary">WhatsApp</button></a>` : ''}</td></tr>`; }).join('')}
    </table>`).join('') || '<p class="muted">Nenhuma notificação/mediação registrada.</p>'}
    </div>`;
  el.querySelectorAll('[data-occ]').forEach(ch => ch.onclick = () => ch.classList.toggle('on'));
  const wSaveBtn = $('#wSave'); if (wSaveBtn) wSaveBtn.onclick = async () => {
    if (!$('#wStudent').value) return toast('Selecione um aluno.');
    try {
      const summon = !!$('#wSummon')?.checked;
      const { rows: wrows } = await insertAdaptive('warnings',
        { student_id: +$('#wStudent').value, class_id: ui.classId, date: ui.date,
          occurrence: [...el.querySelectorAll('[data-occ].on')].map(c => c.dataset.occ).join('; ') || 'Ocorrência registrada',
          measure: [$('#wDetail').value, $('#wMeasure').value].filter(Boolean).join(' · '), severity: $('#wSev').value,
          created_by: profile.name || profile.email, created_by_id: profile.id,
          summon_guardian: summon, summon_message: $('#wSummonMsg')?.value.trim() || '' },
        ['summon_guardian', 'summon_message', 'created_by_id']);
      if (summon) {
        const st = studentById(+$('#wStudent').value);
        try { await insert('guardian_visits', [{ student_id: st.id, class_id: ui.classId,
          guardian_name: st.guardian_name || '', status: 'chamado', date: ui.date,
          note: 'Convocação por notificação/mediação' +
            ($('#wSummonMsg')?.value.trim() ? ': ' + $('#wSummonMsg').value.trim() : ''),
          warning_id: wrows?.[0]?.id || null,
          recorded_by: profile.id, recorded_by_name: profile.name || profile.email }]); }
        catch { toast('Notificação/Mediação salva. Rode o SQL atualizar-2026-12-27c.sql para registrar a convocação.'); }
      }
      await audit('Notificação/Mediação', studentById(+$('#wStudent').value)?.name || '');
      await loadData(); renderSchool(); toast('Notificação/Mediação registrada. O responsável já vê no portal.');
    } catch (e) { toast(e.message); }
  };
  const pa = $('#wPrintAll'); if (pa) pa.onclick = () => printWarnings(null);
  const wpd = $('#wPrintDay'); if (wpd) wpd.onclick = () => printWarningsDay(todayWarns);
  const wpd2 = $('#wPrintDay2'); if (wpd2) wpd2.onclick = () => printWarningsDay(todayWarns);
  const wps = $('#wPrintSimple'); if (wps) wps.onclick = () => printWarningsSimple(state.warnings);
  const wpsd = $('#wPrintSimpleDay'); if (wpsd) wpsd.onclick = () => printWarningsSimple(todayWarns);
  el.querySelectorAll('[data-print-warn]').forEach(b => b.onclick = () => printWarnings(+b.dataset.printWarn));
  el.querySelectorAll('[data-del-warn]').forEach(b => b.onclick = async () => {
    const w = state.warnings.find(x => x.id === +b.dataset.delWarn);
    if (!confirm(`Excluir a notificação/mediação de ${studentById(w.student_id)?.name || ''} em ${fmtDate(w.date)}?`)) return;
    try { await del('warnings', '?id=eq.' + w.id); await audit('Excluir notificação/mediação', studentById(w.student_id)?.name || '');
      await loadData(); renderSchool(); toast('Notificação/Mediação excluída.'); }
    catch (e) { toast('Não excluiu: ' + e.message + ' Rode o SQL atualizar-advertencia-editar-excluir.sql no Supabase.'); }
  });
  el.querySelectorAll('[data-edit-warn]').forEach(b => b.onclick = () => {
    const w = state.warnings.find(x => x.id === +b.dataset.editWarn); const st = studentById(w.student_id);
    modal(`<h3>Editar notificação/mediação — ${esc(st?.name || '')}</h3>
      <label>Data <input type="date" id="ewDate" value="${w.date}"></label>
      <label>Ocorrência <input id="ewOcc" value="${esc(w.occurrence)}"></label>
      <label>Detalhe/medida <input id="ewMeasure" value="${esc(w.measure || '')}"></label>
      <label>Gravidade <select id="ewSev">
        <option value="amarela" ${w.severity==='amarela'?'selected':''}>🟡 Amarela — leve</option>
        <option value="laranja" ${w.severity==='laranja'?'selected':''}>🟠 Laranja — média</option>
        <option value="vermelha" ${w.severity==='vermelha'?'selected':''}>🔴 Vermelha — grave</option></select></label>
      <button id="ewSave">Salvar alterações</button>`);
    $('#ewSave').onclick = async () => {
      try { await patch('warnings', '?id=eq.' + w.id, { date: $('#ewDate').value,
          occurrence: $('#ewOcc').value, measure: $('#ewMeasure').value, severity: $('#ewSev').value });
        await audit('Editar notificação/mediação', st?.name || ''); closeModal();
        await loadData(); renderSchool(); toast('Notificação/Mediação atualizada. O responsável já vê a correção no portal.'); }
      catch (e) { toast('Não salvou: ' + e.message + ' Rode o SQL atualizar-advertencia-editar-excluir.sql no Supabase.'); }
    };
  });
  el.querySelectorAll('[data-bilhete]').forEach(b => b.onclick = () => {
    const w = state.warnings.find(x => x.id === +b.dataset.bilhete); const s = studentById(w.student_id);
    copyText(msgAdvertencia(s, w));
  });
}

/* ---------- Atrasados do dia / Corredor (coordenação/ADM) ---------- */
const OCC_LABEL = { atrasado: '⏰ Atrasados do dia', corredor: '🚶 Corredor' };
const occList = () => Array.isArray(state?.occurrences) ? state.occurrences : null;
const occToday = kind => (occList() || []).filter(o =>
  o.kind === kind && o.date === ui.date && studentInUnit(o.student_id) &&
  inGlobalShift(classById(o.class_id) || studentClass(o.student_id).c));
function viewOccurrences(el, kind) {
  if (!isAdmRole()) { el.innerHTML = '<div class="card">Atrasados/Corredor é só para coordenação e ADM.</div>'; return; }
  if (!occList()) {
    el.innerHTML = `<div class="card"><h3>${OCC_LABEL[kind]}</h3>
      <p class="imp-alert"><b>Falta ativar no banco:</b> rode o SQL
      <b>atualizar-2026-12-27c.sql</b> (ou o CORRIGIR-portal-pais.sql inteiro)
      no Supabase → Correr, e atualize a página.</p></div>`;
    return;
  }
  const yearClasses = sortClasses(state.classes.filter(c => c.year === ui.year &&
    classInUnit(c) && !isSpecial(c) &&
    (!ui.shiftFilter || shiftLabel(c) === ui.shiftFilter)));
  if (!yearClasses.some(c => c.id === ui.occClassId))
    ui.occClassId = ui.classId && yearClasses.some(c => c.id === ui.classId)
      ? ui.classId : yearClasses[0]?.id || null;
  const today = occToday(kind).sort(byClassThenCall(
    o => studentById(o.student_id) || { name: '' },
    o => classById(o.class_id) || studentClass(o.student_id).c));
  const q = (ui.occSearch || '').trim().toLowerCase();
  const students = (ui.occClassId ? classStudents(ui.occClassId) : [])
    .filter(st => !q || st.name.toLowerCase().includes(q));
  const occOf = sid => today.find(o => o.student_id === sid);
  const msgOcc = (st, o) => withPortalLink(
    `Olá, ${st.guardian_name || 'responsável'}! Aqui é da ${state.settings.school_name || 'escola'}. ` +
    (kind === 'atrasado'
      ? `Registramos atraso de ${st.name} hoje (${fmtDate(ui.date)}). Pedimos atenção ao horário de entrada.`
      : `Registramos ocorrência de corredor com ${st.name} hoje (${fmtDate(ui.date)})` +
        (o?.note ? ': ' + o.note : '') + '. Conversamos com o aluno na escola.') +
    ' Acompanhe pelo portal do responsável. Obrigado!', 'Acompanhe');
  el.innerHTML = `<div class="card"><h3>${OCC_LABEL[kind]} — marcar ${kind === 'atrasado' ? 'atraso' : 'ocorrência de corredor'} · ${fmtDate(ui.date)}${ui.shiftFilter ? ' · ' + esc(ui.shiftFilter) : ''}</h3> ${kind === 'atrasado' ? 'atraso' : 'ocorrência de corredor'}</h3>
    <div class="row">
      <div style="flex:2">${classPickerHtml(yearClasses, ui.occClassId, 'data-occ-class')}</div>
      <label style="flex:2">Buscar aluno por nome
        <input id="occSearch" value="${esc(ui.occSearch || '')}" placeholder="Digite o nome…"></label>
    </div>
    <table><tr><th>Nº</th><th>Aluno</th><th>Anotação (opcional)</th><th></th></tr>
    ${students.map(st => { const o = occOf(st.id); return `<tr>
      <td>${st.call_number ?? ''}</td>
      <td><b>${esc(st.name)}</b>${o ? ' <span class="badge laranja">já registrado hoje · atenção ' + o.attention_count + '</span>' : ''}</td>
      <td><input id="occ-note-${st.id}" placeholder="${kind === 'atrasado' ? 'Ex.: chegou 7h40, ônibus atrasou' : 'Ex.: fora de sala no 3º horário'}"></td>
      <td><button data-occ-add="${st.id}">${o ? '+1 atenção' : 'Marcar ocorrência'}</button></td></tr>`; }).join('')
      || '<tr><td colspan="4">Nenhum aluno nesta turma/busca.</td></tr>'}
    </table></div>
<div class="card"><h3>${OCC_LABEL[kind]} — ${fmtDate(ui.date)} (${today.length})</h3>
    <p class="muted">Coordenação/ADM. Marque a ocorrência ou a anotação, conte quantas
    vezes chamou a atenção (<b>− contador +</b>) e, a partir de <b>2</b>, libere
    <b>encaminhar p/ mediação</b> (aparece em Notificações / Mediações). Recado ao responsável por WhatsApp e portal.</p>
    <h4>Alunos com ocorrência hoje (${today.length})</h4>
    ${today.map(o => { const st = studentById(o.student_id); if (!st) return '';
      const cls = classById(o.class_id) || studentClass(st.id).c;
      return `<div class="rede-update"><b>${esc(st.name)}</b>
        <span class="muted">turma ${esc(classLabel(cls) || '—')} · por ${esc(o.created_by_name || 'coordenação')} ${fmtDateTime(o.created_at)}</span>
        ${o.warned ? '<span class="badge vermelha">notificado</span>' : ''}
        ${o.parent_notified_at ? '<span class="badge ok">responsável avisado</span>' : ''}
        <br>${esc(o.note || '(sem anotação)')}
        <div class="row" style="align-items:center">
          <span>Chamou a atenção:
            <button class="secondary" data-occ-minus="${o.id}">−</button>
            <b>${o.attention_count}</b>
            <button class="secondary" data-occ-plus="${o.id}">+</button></span>
          ${o.attention_count >= 2 && !o.warned
            ? `<button class="danger" data-occ-warn="${o.id}">⚠️ Encaminhar p/ mediação</button>` : ''}
          <button class="secondary" data-occ-edit="${o.id}">✏️ Editar anotação</button>
          <button class="secondary" data-occ-del="${o.id}">🗑 Excluir</button>
          <button class="secondary" data-occ-portal="${o.id}">📣 Recado no portal</button>
          ${canWhatsAppFamilies() && digits(st.guardian_phone)
            ? `<a target="_blank" href="https://wa.me/55${digits(st.guardian_phone)}?text=${encodeURIComponent(msgOcc(st, o))}"><button class="secondary">WhatsApp ao responsável</button></a>`
            : '<span class="muted">sem telefone do responsável</span>'}
        </div></div>`; }).join('')
      || '<p class="muted">Nenhuma ocorrência registrada hoje.</p>'}
  </div>`;
  bindClassPicker(el, 'data-occ-class', v => { if (v) { ui.occClassId = +v; renderSchool(); } });
  const search = $('#occSearch');
  if (search) search.onchange = e => { ui.occSearch = e.target.value; renderSchool(); };
  const refresh = async () => { await loadData(); renderSchool(); };
  el.querySelectorAll('[data-occ-add]').forEach(b => b.onclick = async () => {
    const sid = +b.dataset.occAdd, st = studentById(sid);
    const note = ($('#occ-note-' + sid)?.value || '').trim();
    const existing = occOf(sid);
    try {
      if (existing) await patch('school_occurrences', '?id=eq.' + existing.id,
        { attention_count: existing.attention_count + 1,
          note: note || existing.note, updated_at: new Date().toISOString() });
      else await insert('school_occurrences', [{ kind, student_id: sid,
        class_id: ui.occClassId, date: ui.date, note, attention_count: 1,
        created_by: profile.id, created_by_name: profile.name || profile.email }]);
      await audit(OCC_LABEL[kind], st?.name || '');
      await refresh(); toast('Ocorrência registrada. ✅');
    } catch (e) { toast(dbErrorPT(e)); }
  });
  const bump = async (id, delta) => {
    const o = today.find(x => x.id === id); if (!o) return;
    const n = Math.max(0, o.attention_count + delta);
    o.attention_count = n; renderSchool(); // otimista, sem pular a tela
    try { await patch('school_occurrences', '?id=eq.' + id,
      { attention_count: n, updated_at: new Date().toISOString() }); }
    catch (e) { toast(dbErrorPT(e)); await refresh(); }
  };
  el.querySelectorAll('[data-occ-plus]').forEach(b => b.onclick = () => bump(+b.dataset.occPlus, 1));
  el.querySelectorAll('[data-occ-minus]').forEach(b => b.onclick = () => bump(+b.dataset.occMinus, -1));
  el.querySelectorAll('[data-occ-warn]').forEach(b => b.onclick = async () => {
    const o = today.find(x => x.id === +b.dataset.occWarn);
    const st = studentById(o.student_id);
    if (!confirm('Encaminhar p/ mediação ' + (st?.name || 'aluno') + ' (' + o.attention_count +
      ' chamadas de atenção hoje)? Vai para o painel de Notificações / Mediações e o responsável vê no portal.')) return;
    try {
      await insertAdaptive('warnings',
        { student_id: st.id, class_id: o.class_id, date: ui.date,
          occurrence: (kind === 'atrasado' ? 'Atrasos repetidos' : 'Correu no corredor / pátio') +
            ' — ' + o.attention_count + ' chamadas de atenção no dia',
          measure: o.note || '', severity: 'amarela',
          created_by: profile.name || profile.email, created_by_id: profile.id },
        ['created_by_id']);
      await patch('school_occurrences', '?id=eq.' + o.id,
        { warned: true, updated_at: new Date().toISOString() });
      await audit('Advertiu por ' + kind, st?.name || '');
      await refresh(); toast('Notificação/Mediação registrada. ⚠️');
    } catch (e) { toast(dbErrorPT(e)); }
  });
  el.querySelectorAll('[data-occ-edit]').forEach(b => b.onclick = () => {
    const o = today.find(x => x.id === +b.dataset.occEdit);
    const st = studentById(o.student_id);
    modal(`<h3>✏️ Editar anotação — ${esc(st?.name || '')}</h3>
      <label>Anotação <textarea id="occEditNote" rows="3">${esc(o.note || '')}</textarea></label>
      <button id="occEditSave">Salvar</button>`);
    $('#occEditSave').onclick = async () => {
      try { await patch('school_occurrences', '?id=eq.' + o.id,
          { note: $('#occEditNote').value.trim(), updated_at: new Date().toISOString() });
        closeModal(); await refresh(); toast('Anotação atualizada.'); }
      catch (e) { toast(dbErrorPT(e)); }
    };
  });
  el.querySelectorAll('[data-occ-del]').forEach(b => b.onclick = async () => {
    const o = today.find(x => x.id === +b.dataset.occDel);
    if (!confirm('Excluir esta ocorrência de ' + (studentById(o.student_id)?.name || 'aluno') + '?')) return;
    try { await del('school_occurrences', '?id=eq.' + o.id);
      await audit('Excluiu ocorrência ' + kind, studentById(o.student_id)?.name || '');
      await refresh(); toast('Ocorrência excluída.'); }
    catch (e) { toast(dbErrorPT(e)); }
  });
  el.querySelectorAll('[data-occ-portal]').forEach(b => b.onclick = async () => {
    const o = today.find(x => x.id === +b.dataset.occPortal);
    const st = studentById(o.student_id);
    try {
      await insert('notices', [{ title: kind === 'atrasado' ? '⏰ Atraso registrado' : '🚶 Ocorrência de corredor',
        body: msgOcc(st, o), scope: 'aluno', student_id: st.id,
        created_by: profile.name || profile.email }]);
      await patch('school_occurrences', '?id=eq.' + o.id,
        { parent_notified_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      await refresh(); toast('Recado enviado ao portal do responsável. 📣');
    } catch (e) { toast(dbErrorPT(e)); }
  });
}
function viewBoletim(el) {
  const day = state.attendance.filter(a => a.date === ui.date && classInUnit(classById(a.class_id)));
  const faltas = day.filter(a => a.status === 'falta').length;
  const total = state.enrollments.filter(e => e.year === ui.year && classInUnit(classById(e.class_id))).length || 1;
  const ranking = state.classes.filter(c => c.year === ui.year && classInUnit(c)).map(c => ({
    c, n: day.filter(a => a.class_id === c.id && a.status === 'falta').length,
    total: classStudents(c.id).length })).sort((a, b) => b.n - a.n);
  const occ = {};
  state.warnings.filter(w => w.date === ui.date).forEach(w => occ[w.occurrence] = (occ[w.occurrence] || 0) + 1);
  const retornosHoje = state.events.filter(e => e.created_at?.slice(0, 10) === ui.date && e.kind !== 'visualizou').length;
  el.innerHTML = `<div class="card"><h3>Boletim de ${fmtDate(ui.date)}</h3>
    <div class="grid">
      <div><div class="stat">${faltas}</div>Faltas (${(100 * faltas / total).toFixed(1)}% dos alunos)</div>
      <div><div class="stat">${state.warnings.filter(w => w.date === ui.date).length}</div>Notificações / Mediações no dia</div>
      <div><div class="stat">${retornosHoje}</div>Retornos de responsáveis no dia</div>
    </div>
    <h4>Ranking de faltas por turma</h4>
    <table><tr><th>Turma</th><th>Faltas</th><th>Alunos</th><th>%</th></tr>
    ${ranking.map(r => `<tr><td><a href="#" data-boletim-class="${r.c.id}">${esc(classLabel(r.c))}</a></td><td>${r.n}</td><td>${r.total}</td>
      <td>${r.total ? (100 * r.n / r.total).toFixed(1) : 0}%</td></tr>`).join('')}</table>
    <h4>Ocorrências do dia</h4>
    ${Object.entries(occ).map(([k, v]) => `<p>${esc(k)}: <b>${v}</b></p>`).join('') || '<p class="muted">Nenhuma.</p>'}
    <h4>☰ Frequência escolar por aluno em ${ui.year} (quantidade de aulas)</h4>
    <p class="muted">${FREQ_RULE}</p>
    <div class="row"><label style="flex:2">☰ Turma (menu de turmas)
      <select id="boletimClass"><option value="">Todas as turmas</option>
      ${sortClasses(state.classes.filter(c => c.year === ui.year && classInUnit(c) && !isSpecial(c)))
        .map(c => `<option value="${c.id}" ${String(ui.boletimClassId) === String(c.id) ? 'selected' : ''}>Turma ${esc(classLabel(c))} — ${classStudents(c.id).length} aluno(s)</option>`).join('')}
      </select></label></div>
    <div class="chips">
      <button type="button" class="chip ${!ui.boletimClassId ? 'on' : ''}" data-boletim-chip="">Todas</button>
      ${sortClasses(state.classes.filter(c => c.year === ui.year && classInUnit(c) && !isSpecial(c)))
        .map(c => `<button type="button" class="chip ${String(ui.boletimClassId) === String(c.id) ? 'on' : ''}" data-boletim-chip="${c.id}">${esc(classLabel(c))}</button>`).join('')}
    </div>
    <table><tr><th>Turma</th><th>Nº</th><th>Aluno</th><th>Total de aulas</th><th>Aulas faltadas</th><th>Frequência</th></tr>
    ${state.enrollments.filter(e => e.year === ui.year && classInUnit(classById(e.class_id)) &&
        (!ui.boletimClassId || String(e.class_id) === String(ui.boletimClassId)))
      .map(e => ({ s: studentById(e.student_id), e })).filter(r => r.s)
      .sort(byClassThenCall(r => r.s, r => classById(r.e.class_id)))
      .map(r => { const f = frequencyOf(r.s.id); const sc = studentClass(r.s.id);
        return `<tr><td>${esc(classById(r.e.class_id)?.name || '')}</td><td>${sc.call === 999 ? '' : sc.call}</td>
        <td><a href="#" data-hist="${r.s.id}">${esc(r.s.name)}</a></td><td>${f.total}</td><td>${f.missed}</td>
        <td><b>${f.pct == null ? '—' : f.pct.toFixed(1) + '%'}</b></td></tr>`; }).join('')
      || '<tr><td colspan="6">Sem alunos matriculados neste ano.</td></tr>'}
    </table>
    </div>`;
  el.querySelectorAll('[data-hist]').forEach(a => a.onclick = e => { e.preventDefault(); historicoModal(+a.dataset.hist); });
  const bc = $('#boletimClass');
  if (bc) bc.onchange = e => { ui.boletimClassId = e.target.value; renderSchool(); };
  el.querySelectorAll('[data-boletim-chip]').forEach(b => b.onclick = () => {
    ui.boletimClassId = b.dataset.boletimChip; renderSchool(); });
  el.querySelectorAll('[data-boletim-class]').forEach(a => a.onclick = e => {
    e.preventDefault(); ui.boletimClassId = a.dataset.boletimClass; renderSchool(); });
}


/* ---------- Fotos do Conselho Tutelar (bucket privado) ---------- */
const CONSELHO_PHOTO_MAX = 5 * 1024 * 1024;
let conselhoPendingPhotos = []; // {file,url,name} antes de enviar à rede
const referralPhotosOf = rid =>
  (Array.isArray(state?.referralAttachments) ? state.referralAttachments : [])
    .filter(a => a.referral_id === rid);
async function compressPhoto(file) {
  // Reduz foto de celular (máx. 1600px, JPEG) quando o navegador
  // consegue ler; HEIC/sem suporte mantém o original se couber.
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size <= 900 * 1024)
    return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.82));
    if (blob && blob.size < file.size)
      return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg',
        { type: 'image/jpeg' });
  } catch {}
  return file;
}
async function prepareConselhoPhotos(fileList) {
  const out = [];
  for (const raw of [...fileList]) {
    if (raw.type === 'application/pdf') {
      if (raw.size > CONSELHO_PHOTO_MAX) { toast('PDF maior que 5 MB: "' + raw.name + '" não entrou.'); continue; }
      out.push(raw); continue;
    }
    if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(raw.type)) {
      toast('Só foto/imagem ou PDF: "' + raw.name + '" não entrou.'); continue;
    }
    if (raw.size > 15 * 1024 * 1024) {
      toast('Foto muito grande (mais de 15 MB): "' + raw.name + '" não entrou.'); continue;
    }
    const file = await compressPhoto(raw);
    if (file.size > CONSELHO_PHOTO_MAX) {
      toast('Foto maior que 5 MB mesmo reduzindo: "' + raw.name + '" não entrou.'); continue;
    }
    out.push(file);
  }
  return out;
}
async function uploadConselhoPhoto(referralId, studentId, file) {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase()
    .replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = referralId + '/' + Date.now() + '-' +
    Math.random().toString(36).slice(2, 8) + '.' + ext;
  const res = await fetch(CFG.url + '/storage/v1/object/conselho-fotos/' + path, {
    method: 'POST',
    headers: { apikey: CFG.anon,
      Authorization: 'Bearer ' + schoolSession.access_token,
      'Content-Type': file.type || 'image/jpeg', 'x-upsert': 'false' },
    body: file });
  if (!res.ok) throw new Error('upload da foto falhou (erro ' + res.status + ')');
  try {
    await insert('referral_attachments', [{
      referral_id: referralId, student_id: studentId || null,
      storage_path: path, file_name: file.name,
      mime_type: file.type || 'image/jpeg', size_bytes: file.size,
      uploaded_by: profile.id,
      uploaded_by_name: profile.name || profile.email }]);
  } catch (e) {
    // Sem o registro, a foto fica invisível: tenta apagar do bucket.
    fetch(CFG.url + '/storage/v1/object/conselho-fotos/' + path, {
      method: 'DELETE',
      headers: { apikey: CFG.anon,
        Authorization: 'Bearer ' + schoolSession.access_token } }).catch(() => {});
    throw e;
  }
}
async function conselhoPhotoSignedUrl(path) {
  const res = await fetch(CFG.url + '/storage/v1/object/sign/conselho-fotos/' + path, {
    method: 'POST',
    headers: { apikey: CFG.anon, 'Content-Type': 'application/json',
      Authorization: 'Bearer ' + schoolSession.access_token },
    body: JSON.stringify({ expiresIn: 3600 }) });
  if (!res.ok) throw new Error('erro ' + res.status);
  const d = await res.json();
  return CFG.url + '/storage/v1' + (d.signedURL || d.signedUrl || '');
}
function conselhoPhotosHtml(referralId, canManage) {
  if (!Array.isArray(state?.referralAttachments))
    return `<h4>📷 Fotos do caso</h4>
      <p class="imp-alert"><b>Falta ativar no banco:</b> rode o SQL
      <b>atualizar-fotos-conselho.sql</b> (ou o CORRIGIR-portal-pais.sql)
      no Supabase para anexar fotos.</p>`;
  const photos = referralPhotosOf(referralId);
  return `<h4>📷 Fotos do caso (${photos.length})</h4>
    <p class="muted">🔒 Armazenamento privado: só coordenação/ADM e,
    neste caso encaminhado, a Proteção Social. Anexe só o necessário ao caso.</p>
    <div class="photo-grid">${photos.map(a => `
      <figure class="photo-item">
        ${a.mime_type === 'application/pdf'
          ? '<button class="secondary" data-conselho-pdf="' + esc(a.storage_path) + '">📄 Abrir PDF</button>'
          : '<img data-conselho-photo="' + esc(a.storage_path) + '" alt="Foto do caso" loading="lazy">'}
        <figcaption>${esc(a.file_name || 'foto')}<br>
        <span class="muted">${esc(a.uploaded_by_name || 'escola')} ·
        ${fmtDateTime(a.created_at)}</span>
        ${canManage ? `<br><button class="secondary" data-photo-del="${a.id}">🗑 Excluir foto</button>` : ''}
        </figcaption></figure>`).join('')
      || '<p class="muted">Nenhuma foto anexada ainda.</p>'}</div>
    ${canManage ? `<div class="row">
      <label class="photo-btn">📷 Tirar foto
        <input type="file" accept="image/*" capture="environment" multiple
          class="hidden" data-photo-input="${referralId}"></label>
      <label class="photo-btn secondary">🖼 Anexar da galeria
        <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          multiple class="hidden" data-photo-input="${referralId}"></label>
      <label class="photo-btn secondary">📄 Anexar documento (PDF)
        <input type="file" accept="application/pdf"
          multiple class="hidden" data-photo-input="${referralId}"></label>
    </div>` : ''}`;
}
function bindConselhoPhotos(root, rerender) {
  (root || document).querySelectorAll('[data-conselho-photo]').forEach(img => {
    conselhoPhotoSignedUrl(img.dataset.conselhoPhoto)
      .then(url => { img.src = url; img.onclick = () => window.open(url, '_blank'); })
      .catch(() => { img.alt = 'Foto indisponível (rode o SQL atualizar-fotos-conselho.sql)'; });
  });
  (root || document).querySelectorAll('[data-conselho-pdf]').forEach(b => {
    b.onclick = async () => { try { window.open(await conselhoPhotoSignedUrl(b.dataset.conselhoPdf), '_blank'); }
      catch { toast('PDF indisponível: rode o SQL atualizar-fluxo-secretaria-lgpd.sql.'); } };
  });
  (root || document).querySelectorAll('[data-photo-input]').forEach(inp => {
    inp.onchange = async () => {
      const rid = +inp.dataset.photoInput;
      const ref = (state.protectionReferrals || []).find(r => r.id === rid);
      const files = await prepareConselhoPhotos(inp.files);
      let ok = 0;
      for (const f of files) {
        try { await uploadConselhoPhoto(rid, ref?.student_id, f); ok++; }
        catch (e) { toast('Não anexou "' + f.name + '": ' + e.message +
          ' Rode o SQL atualizar-fotos-conselho.sql no Supabase.'); }
      }
      if (ok) {
        await audit('Rede de Proteção', ok + ' foto(s) anexada(s) ao encaminhamento ' + rid);
        ui.protectionOpenId = rid;
        await loadData(); rerender();
        toast(ok + ' anexo(s) ao caso. 📎');
      }
      inp.value = '';
    };
  });
  (root || document).querySelectorAll('[data-photo-del]').forEach(b => {
    b.onclick = async () => {
      const a = (state.referralAttachments || []).find(x => x.id === +b.dataset.photoDel);
      if (!a || !confirm('Excluir esta foto do caso? Não tem volta.')) return;
      try {
        await fetch(CFG.url + '/storage/v1/object/conselho-fotos/' + a.storage_path, {
          method: 'DELETE',
          headers: { apikey: CFG.anon,
            Authorization: 'Bearer ' + schoolSession.access_token } });
        await del('referral_attachments', '?id=eq.' + a.id);
        ui.protectionOpenId = a.referral_id;
        await loadData(); rerender(); toast('Foto excluída.');
      } catch (e) { toast('Não excluiu: ' + e.message); }
    };
  });
}

function viewConselho(el) {
  const from = ui.conselhoFrom || (ui.year + '-01-01'), to = ui.conselhoTo || todayISO();
  const rows = state.students.filter(s => studentInUnit(s.id)).map(s => {
    const abs = absencesOf(s.id).filter(a => a.date >= from && a.date <= to)
      .sort((a, b) => a.date.localeCompare(b.date));
    const warn = state.warnings.filter(w => w.student_id === s.id && w.date >= from && w.date <= to);
    const justOf = a => state.events.find(e => e.student_id === s.id && e.kind === 'justificativa' &&
      e.ref_type === 'falta' && (e.ref_id === a.id || e.ref_date === a.date));
    const justified = abs.filter(a => justOf(a)).length;
    const obs = (state.observations || []).filter(o => o.student_id === s.id &&
      o.include_conselho && o.date >= from && o.date <= to)
      .sort((a, b) => a.date.localeCompare(b.date));
    return { s, abs, warn, obs, justOf, justified, unjustified: abs.length - justified };
  }).filter(r => r.abs.length).sort(byClassThenCall(r => r.s));
  el.innerHTML = `<div class="card"><h3>Conselho Tutelar — relatório por aluno</h3>
    <p class="muted">Escolha o período e clique em <b>Gerar relatório</b> no aluno. A lista vem agrupada por turma, em ordem.</p>
    <div class="row"><label>De <input type="date" id="cFrom" value="${from}"></label>
    <label>Até <input type="date" id="cTo" value="${to}"></label>
    <button id="cGo">Atualizar período</button></div>
    <table><tr><th>Turma</th><th>Nº</th><th>Aluno</th><th>Faltas</th><th>Justificadas</th><th>Não justificadas</th><th>Notificações / Mediações</th><th>Frequência (aulas)</th><th></th></tr>
    ${rows.map(r => { const sc = studentClass(r.s.id); return `<tr><td>${esc(sc.c?.name || '')}</td><td>${sc.call === 999 ? '' : sc.call}</td><td>${esc(r.s.name)}</td><td><b>${r.abs.length}</b></td><td>${r.justified}</td><td>${r.unjustified}</td><td>${r.warn.length}</td>
      <td>${(() => { const f = frequencyOf(r.s.id, from, to); return f.total ? '<b>' + f.pct.toFixed(1) + '%</b> (' + f.present + '/' + f.total + ' aulas)' : '—'; })()}</td>
      <td><button data-report="${r.s.id}">Gerar relatório</button></td></tr>`; }).join('') || '<tr><td colspan="8">Sem faltas no período.</td></tr>'}
    </table></div>
    <div id="cReport"></div>`;
  $('#cGo').onclick = () => { ui.conselhoFrom = $('#cFrom').value; ui.conselhoTo = $('#cTo').value; renderSchool(); };
  el.querySelectorAll('[data-report]').forEach(b => b.onclick = () => {
    const r = rows.find(x => x.s.id === +b.dataset.report); const s = r.s;
    const sc = studentClass(s.id);
    const weekday = iso => ['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'][new Date(iso + 'T12:00:00').getDay()];
    const freq = frequencyOf(s.id, from, to);
    const texto = `RELATÓRIO DE PERMANÊNCIA ATIVA — CONSELHO TUTELAR\n` +
      `${BRAND_TAGLINE}\n${BRAND_AUTHOR}\n` +
      `Escola: ${state.settings.school_name || '—'} · Período: ${fmtDate(from)} a ${fmtDate(to)}\n\n` +
      `Aluno(a): ${s.name}\nTurma/Série: ${sc.c?.name || '—'} ${sc.c?.grade || ''} · Nº de chamada: ${sc.call === 999 ? '—' : sc.call} · Matrícula: ${s.enrollment}\n` +
      `CPF: ${s.cpf || '—'} · Nascimento: ${fmtDate(s.birth_date) || '—'}\nEndereço: ${s.address || '—'}\n` +
      `Responsável: ${s.guardian_name || '—'} · CPF resp.: ${s.guardian_cpf || '—'} · Telefone: ${s.guardian_phone || '—'} · E-mail: ${s.guardian_email || '—'}\n\n` +
      `No período, o(a) aluno(a) registrou ${r.abs.length} falta(s): ${r.justified} justificada(s) e ${r.unjustified} não justificada(s), ` +
      `além de ${r.warn.length} notificação/mediação(s).\n` +
      (freq.total
        ? `Frequência escolar: ${freq.pct.toFixed(1)}% (${freq.present} de ${freq.total} aulas; ${freq.missed} aula(s) faltada(s)). ` +
          `Regra: soma as aulas dos dias letivos do calendário (dia sem quantidade = 5 aulas; feriado/recesso não contam) e a falta desconta as aulas do dia.\n`
        : 'Frequência escolar: sem aulas registradas no calendário do período.\n') +
      `\nDias de falta:\n` +
      r.abs.map(a => { const j = r.justOf(a); return `- ${fmtDate(a.date)} (${weekday(a.date)}): ${j ? 'JUSTIFICADA — ' + (j.reason || '') + (j.message ? ' · ' + j.message : '') : 'NÃO JUSTIFICADA'}`; }).join('\n') +
      (r.obs.length ? `\n\nObservações dos professores (notificações/mediações orais/elogios marcados para o Conselho):\n` +
        r.obs.map(o => `- ${fmtDate(o.date)}: ${o.topics}${o.detail ? ' · ' + o.detail : ''} (${o.teacher_name || 'professor'})`).join('\n') : '');
    $('#cReport').innerHTML = `<div class="card" id="cReportCard">
      ${brandLogoHtml('brand-logo-sm')}
      <h3>Relatório — ${esc(s.name)}</h3>
      <table>
        <tr><th>Aluno(a)</th><td>${esc(s.name)}</td><th>Turma/Série</th><td>${esc(sc.c?.name || '—')} ${esc(sc.c?.grade || '')}</td></tr>
        <tr><th>Nº de chamada</th><td>${sc.call === 999 ? '—' : sc.call}</td><th>Matrícula</th><td>${esc(s.enrollment)}</td></tr>
        <tr><th>CPF</th><td>${esc(s.cpf || '—')}</td><th>Nascimento</th><td>${fmtDate(s.birth_date) || '—'}</td></tr>
        <tr><th>Endereço</th><td colspan="3">${esc(s.address || '—')}</td></tr>
        <tr><th>Responsável</th><td>${esc(s.guardian_name || '—')}</td><th>CPF responsável</th><td>${esc(s.guardian_cpf || '—')}</td></tr>
        <tr><th>Telefone</th><td>${esc(s.guardian_phone || '—')}</td><th>E-mail</th><td>${esc(s.guardian_email || '—')}</td></tr>
        <tr><th>Escola</th><td>${esc(state.settings.school_name || '—')}</td><th>Período</th><td>${fmtDate(from)} a ${fmtDate(to)}</td></tr>
      </table>
      <p>No período, o(a) aluno(a) registrou <b>${r.abs.length} falta(s)</b>: <b>${r.justified} justificada(s)</b> e
      <b>${r.unjustified} não justificada(s)</b>, além de <b>${r.warn.length} notificação/mediação(s)</b>.</p>
      <p>${freqLine(s.id, from, to)}<br><span class="muted">${FREQ_RULE}</span></p>
      <h4>Dias de falta</h4>
      <table><tr><th>Data</th><th>Dia da semana</th><th>Justificada?</th><th>Motivo / retorno do responsável</th></tr>
      ${r.abs.map(a => { const j = r.justOf(a); const st = guardianStatus(s.id, 'falta', a.id, a.date);
        return `<tr><td>${fmtDate(a.date)}</td><td>${weekday(a.date)}</td>
        <td>${j ? '<span class="badge ok">Sim</span>' : '<span class="badge vermelha">Não</span>'}</td>
        <td>${j ? esc((j.reason || '') + (j.message ? ' · ' + j.message : '')) : esc(st.label)}</td></tr>`; }).join('')}
      </table>
      ${r.obs.length ? `<h4>Observações dos professores marcadas para o Conselho (${r.obs.length})</h4>
      <table><tr><th>Data</th><th>Tópicos</th><th>Detalhe</th><th>Professor</th></tr>
      ${r.obs.map(o => `<tr><td>${fmtDate(o.date)}</td><td>${esc(o.topics)}</td><td>${esc(o.detail)}</td><td>${esc(o.teacher_name)}</td></tr>`).join('')}</table>` : ''}
      ${r.warn.length ? `<h4>Notificações / Mediações no período (${r.warn.length})</h4>
      <table><tr><th>Data</th><th>Ocorrência</th><th>Etiqueta</th></tr>
      ${r.warn.map(w => `<tr><td>${fmtDate(w.date)}</td><td>${esc(w.occurrence)}</td><td><span class="badge ${w.severity}">${SEVERITY[w.severity]}</span></td></tr>`).join('')}</table>` : ''}
      <label>Texto do relatório (copiar)</label>
      <textarea class="copy" id="cTxt" readonly>${esc(texto)}</textarea>
      <button id="cCopy">Copiar relatório</button>
      <button class="secondary" id="cPrint">Imprimir / salvar PDF</button>
      ${isCadastroRole() ? `<h4>📷 Fotos em anexo ao relatório</h4>
      <p class="muted">🔒 Privacidade: anexe <b>só o necessário ao caso</b>.
      As fotos ficam em armazenamento privado, visíveis só para
      coordenação/ADM/secretaria e, ao enviar, para a Proteção Social neste caso.
      Professor e responsável não veem. Até 5 MB por foto (reduzimos a foto do celular).</p>
      <div class="row">
        <label class="photo-btn">📷 Tirar foto
          <input type="file" id="cPhotoCam" accept="image/*" capture="environment" multiple class="hidden"></label>
        <label class="photo-btn secondary">🖼 Anexar da galeria
          <input type="file" id="cPhotoGal" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple class="hidden"></label>
      </div>
      ${Array.isArray(state.referralAttachments) ? '' :
        '<p class="imp-alert"><b>Falta ativar no banco:</b> rode o SQL <b>atualizar-fotos-conselho.sql</b> no Supabase, senão as fotos não sobem (o relatório envia mesmo assim).</p>'}
      <div class="photo-grid" id="cPhotoPreview"></div>
      ${isAdmRole() ? '<p class="muted">Encaminhar para a secretaria é <b>opcional</b>: a coordenação pode enviar direto para a Rede de Proteção, sem passar pela secretaria.</p><button id="cSendSecretaria">🗂 Encaminhar para a secretaria (OPCIONAL — anexar fotos/documentos e ela envia ao Conselho)</button>' : ''}
      <button id="cSendRede">${isSecretaria() ? '🛡 Confirmar e enviar para a Rede de Proteção (portal da Proteção Social)' : '🛡 Enviar direto para a Rede de Proteção (sem secretaria — o encaminhamento é opcional)'}</button>`
        : '<p class="muted">Quem confirma e envia para a Rede de Proteção é a coordenação/ADM/secretaria.</p>'}
    </div>`;
    $('#cCopy').onclick = () => copyText($('#cTxt').value);
    $('#cPrint').onclick = () => window.print();
    conselhoPendingPhotos.forEach(x => URL.revokeObjectURL(x.url));
    conselhoPendingPhotos = [];
    const renderPending = () => {
      const box = $('#cPhotoPreview'); if (!box) return;
      box.innerHTML = conselhoPendingPhotos.map((x, i) => `
        <figure class="photo-item"><img src="${x.url}" alt="Foto anexada">
        <figcaption>${esc(x.file.name)}<br>
        <span class="muted">${(x.file.size / 1024).toFixed(0)} KB</span><br>
        <button class="secondary" data-pending-del="${i}">🗑 Remover</button>
        </figcaption></figure>`).join('')
        || '<p class="muted">Nenhuma foto anexada ainda (opcional).</p>';
      box.querySelectorAll('[data-pending-del]').forEach(b => b.onclick = () => {
        const [gone] = conselhoPendingPhotos.splice(+b.dataset.pendingDel, 1);
        if (gone) URL.revokeObjectURL(gone.url);
        renderPending();
      });
    };
    renderPending();
    const addPending = async inp => {
      const files = await prepareConselhoPhotos(inp.files);
      files.forEach(file => conselhoPendingPhotos.push(
        { file, url: URL.createObjectURL(file) }));
      inp.value = ''; renderPending();
      if (files.length) toast(files.length + ' foto(s) pronta(s) para enviar com o relatório. 📷');
    };
    const cam = $('#cPhotoCam'), gal = $('#cPhotoGal');
    if (cam) cam.onchange = () => addPending(cam);
    if (gal) gal.onchange = () => addPending(gal);
    const cSend = $('#cSendRede');
    const sendReferral = async toSecretaria => {
      if (!Array.isArray(state.protectionReferrals))
        return toast('Rede de Proteção ainda não ativada: rode o SQL atualizar-rede-protecao.sql no Supabase.');
      const open = state.protectionReferrals.find(x => x.student_id === s.id && !x.deleted_at &&
        !['resolvido','arquivado'].includes(x.status));
      if (open && !confirm('Já existe encaminhamento em aberto para ' + s.name +
        ' na Rede de Proteção. Enviar outro mesmo assim?')) return;
      if (!confirm(toSecretaria
        ? 'Encaminhar para a SECRETARIA? Ela recebe o aviso sinalizado, registra o ciente ao abrir, anexa fotos/documentos e envia ao Conselho Tutelar. A Proteção Social só vê depois do envio.'
        : 'Confirmar o envio deste relatório para a Rede de Proteção (Conselho Tutelar)?')) return;
      try {
        cSend.disabled = true;
        const created = await insertAdaptive('protection_referrals', {
          student_id: s.id, class_id: sc.c?.id || null, year: ui.year,
          report_text: texto, status: 'enviado',
          flow_status: toSecretaria ? 'encaminhado_secretaria' : 'enviado_conselho',
          forwarded_secretaria_at: toSecretaria ? new Date().toISOString() : null,
          forwarded_by_name: toSecretaria ? (profile.name || profile.email) : '',
          sent_conselho_at: toSecretaria ? null : new Date().toISOString(),
          sent_conselho_by_name: toSecretaria ? '' : (profile.name || profile.email),
          period_from: from, period_to: to,
          absences_count: r.abs.length, justified_count: r.justified,
          unjustified_count: r.unjustified, warnings_count: r.warn.length,
          created_by: profile.id, created_by_name: profile.name || profile.email },
          ['flow_status','forwarded_secretaria_at','forwarded_by_name','sent_conselho_at','sent_conselho_by_name']);
        const ref = (created.rows || created)[0];
        if (created.removed?.length) toast('⚠ Fluxo da secretaria não ativado no banco: rode o SQL atualizar-fluxo-secretaria-lgpd.sql. O relatório foi registrado mesmo assim.');
        try { await insert('protection_updates', [{ referral_id: ref.id, kind: 'status',
          status: 'enviado', message: toSecretaria
            ? 'Coordenação encaminhou para a secretaria: anexar fotos/documentos e enviar ao Conselho Tutelar.'
            : 'Relatório confirmado e enviado para a Rede de Proteção (Conselho Tutelar).',
          author_id: profile.id, author_name: profile.name || profile.email }]); } catch {}
        let photoOk = 0, photoFail = 0;
        for (const x of conselhoPendingPhotos) {
          try { await uploadConselhoPhoto(ref.id, s.id, x.file); photoOk++; }
          catch { photoFail++; }
        }
        conselhoPendingPhotos.forEach(x => URL.revokeObjectURL(x.url));
        conselhoPendingPhotos = [];
        await audit('Rede de Proteção', 'Encaminhamento de ' + s.name + ' (' + (sc.c?.name || '') + ')' +
          (photoOk ? ' com ' + photoOk + ' foto(s)' : ''));
        ui.protectionOpenId = ref.id; ui.view = 'redeprotecao';
        await loadData(); renderSchool();
        toast((toSecretaria
          ? 'Encaminhado para a secretaria 🗂 Ela foi avisada na fila dela; a Proteção Social só vê após o envio ao Conselho.'
          : 'Encaminhamento enviado: já aparece no portal da Proteção Social. 🛡') +
          (photoOk ? ' ' + photoOk + ' foto(s) anexada(s).' : '') +
          (photoFail ? ' ⚠ ' + photoFail + ' foto(s) NÃO subiram: rode o SQL atualizar-fotos-conselho.sql e anexe na Rede de Proteção.' : ''));
      } catch (e) { cSend.disabled = false; const b2 = $('#cSendSecretaria'); if (b2) b2.disabled = false; toast(dbErrorPT(e)); }
    };
    if (cSend) cSend.onclick = () => sendReferral(false);
    const cSec = $('#cSendSecretaria');
    if (cSec) cSec.onclick = () => sendReferral(true);
    $('#cReportCard').scrollIntoView({ behavior: 'smooth' });
  });
}

/* ---------- Rede de Proteção (Conselho Tutelar) ---------- */
const PROTECTION_STATUS = { enviado: '📨 Enviado', recebido: '✅ Recebido pelo Conselho',
  em_acompanhamento: '👀 Em acompanhamento', visita: '🏠 Visita realizada',
  resolvido: '🎉 Resolvido', arquivado: '🗂 Arquivado' };
const FLOW_STATUS = { criado_coordenacao: '📝 Criado pela coordenação',
  encaminhado_secretaria: '🔴 Encaminhado à secretaria — aguardando ciente',
  ciente_secretaria: '👁 Ciente da secretaria',
  aguardando_anexos: '⏳ Aguardando anexos (fotos/documentos)',
  pronto_envio: '✅ Pronto para enviar ao Conselho',
  enviado_conselho: '📨 Enviado ao Conselho/Rede', retorno: '↩ Retorno do Conselho' };
const flowOf = r => r.flow_status || 'enviado_conselho';
const inSecretariaQueue = r => !r.deleted_at &&
  ['encaminhado_secretaria','ciente_secretaria','aguardando_anexos','pronto_envio'].includes(flowOf(r));
function viewRedeProtecao(el) {
  if (!isCadastroRole()) { el.innerHTML = '<div class="card">Rede de Proteção é só para coordenação, ADM e secretaria.</div>'; return; }
  if (!Array.isArray(state.protectionReferrals) || !Array.isArray(state.protectionUpdates)) {
    el.innerHTML = `<div class="card" id="rede-protecao"><h3>🛡 Rede de Proteção</h3>
      <p class="imp-alert"><b>Falta ativar no banco:</b> rode o SQL <b>atualizar-rede-protecao.sql</b>
      (ou o CORRIGIR-portal-pais.sql inteiro) no Supabase → Correr, e atualize a página.</p></div>`;
    return;
  }
  const yearClasses = sortClasses(state.classes.filter(c => c.year === ui.year && classInUnit(c) && !isSpecial(c)));
  const showDeleted = isAdmRole() && ui.protectionShowDeleted;
  const deletedRefs = state.protectionReferrals.filter(r => r.deleted_at && studentInUnit(r.student_id));
  const refs = state.protectionReferrals.filter(r => studentInUnit(r.student_id) &&
    (showDeleted ? r.deleted_at : !r.deleted_at) &&
    (!ui.protectionStatusFilter || r.status === ui.protectionStatusFilter));
  const auditOf = id => (Array.isArray(state.protectionAudit) ? state.protectionAudit : [])
    .filter(a => a.referral_id === id)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const classOf = r => classById(r.class_id) || studentClass(r.student_id).c;
  const groups = yearClasses.map(c => ({ c, items: refs.filter(r => classOf(r)?.id === c.id) }))
    .filter(g => !ui.protectionClassFilter || String(g.c.id) === String(ui.protectionClassFilter));
  const orphans = refs.filter(r => !classOf(r));
  const updatesOf = id => (state.protectionUpdates || []).filter(u => u.referral_id === id)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const refCard = r => { const st = studentById(r.student_id); const ups = updatesOf(r.id);
    const last = ups[ups.length - 1];
    return `<details class="rede-ref" ${ui.protectionOpenId === r.id ? 'open' : ''}>
      <summary><b>${esc(st?.name || 'Aluno')}</b>
        <span class="muted">turma ${esc(classLabel(classOf(r)) || '—')}</span>
        <span class="badge ${r.status === 'resolvido' ? 'ok' : r.status === 'arquivado' ? 'info' : 'laranja'}">${esc(PROTECTION_STATUS[r.status] || r.status)}</span>
        <span class="badge ${flowOf(r) === 'encaminhado_secretaria' ? 'vermelha' : flowOf(r) === 'enviado_conselho' || flowOf(r) === 'retorno' ? 'ok' : 'info'}">${esc(FLOW_STATUS[flowOf(r)] || flowOf(r))}</span>
        ${presentIds.has(r.student_id) && !r.deleted_at ? '<span class="badge ok">✅ PRESENTE HOJE</span>' : ''}
        ${r.deleted_at ? '<span class="badge vermelha">🗑 EXCLUÍDO em ' + fmtDateTime(r.deleted_at) + ' por ' + esc(r.deleted_by_name || 'coordenação') + '</span>' : ''}
        ${r.edited_at ? '<span class="badge info">✏️ editado em ' + fmtDateTime(r.edited_at) + ' por ' + esc(r.edited_by_name || '') + '</span>' : ''}
        <span class="muted">enviado em ${fmtDateTime(r.created_at)} por ${esc(r.created_by_name || 'escola')} ·
        ${r.absences_count ?? '—'} falta(s) (${r.unjustified_count ?? '—'} não justificada(s)) ·
        ${ups.length} atualização(ões)${last ? ' · último retorno ' + fmtDateTime(last.created_at) +
          (last.message ? ': ' + esc(last.message) : '') : ' · aguardando retorno'}</span></summary>
      <div class="rede-body">
        ${inSecretariaQueue(r) ? `<p class="imp-alert">🗂 <b>Fluxo da secretaria:</b>
          ${esc(FLOW_STATUS[flowOf(r)] || flowOf(r))}.
          ${r.forwarded_secretaria_at ? 'Encaminhado em ' + fmtDateTime(r.forwarded_secretaria_at) + ' por ' + esc(r.forwarded_by_name || 'coordenação') + '. ' : ''}
          ${r.secretaria_ack_at ? '👁 Ciente: ' + esc(r.secretaria_ack_by_name || 'secretaria') + ' em ' + fmtDateTime(r.secretaria_ack_at) + '. ' : 'Ao abrir, o <b>ciente</b> da secretaria fica registrado (quem/quando). '}
          <b>Precisa anexar fotos/documentos e enviar ao Conselho Tutelar.</b>
          A Proteção Social só vê depois do envio.</p>
          ${isSecretaria() || isAdmRole() ? `<div class="row">
            <button class="secondary" data-flow="${r.id}:aguardando_anexos">⏳ Aguardando anexos</button>
            <button class="secondary" data-flow="${r.id}:pronto_envio">✅ Pronto para enviar</button>
            <button data-flow="${r.id}:enviado_conselho">📨 Marcar enviado ao Conselho/Rede</button>
          </div>` : ''}` : ''}
        ${r.sent_conselho_at ? '<p class="muted">📨 Enviado ao Conselho/Rede em ' + fmtDateTime(r.sent_conselho_at) + ' por ' + esc(r.sent_conselho_by_name || 'escola') + '.</p>' : ''}
        <p class="muted">Período do relatório: ${fmtDate(r.period_from)} a ${fmtDate(r.period_to)} ·
          Responsável: ${esc(st?.guardian_name || '—')} · ${esc(st?.guardian_phone || '')}</p>
        <label>Relatório enviado</label>
        <textarea class="copy" readonly id="redeTxt-${r.id}">${esc(r.report_text || '')}</textarea>
        <button class="secondary" data-rede-copy="${r.id}">Copiar relatório</button>
        ${!r.deleted_at ? `<button class="secondary" data-rede-edit="${r.id}">✏️ Editar relatório enviado</button>` : ''}
        ${isAdmRole() && !r.deleted_at ? `<button class="danger" data-rede-del="${r.id}">🗑 Excluir relatório</button>` : ''}
        ${isAdmRole() && r.deleted_at ? `<button data-rede-restore="${r.id}">↩ Restaurar relatório</button>` : ''}
        ${isSecretaria() && !r.deleted_at ? '<span class="muted">Excluir relatório é só coordenação/ADM (fica registrado em auditoria).</span>' : ''}
        ${isAdmRole() ? `<h4>🧾 Auditoria deste relatório (${auditOf(r.id).length})</h4>
        ${auditOf(r.id).map(a => `<p class="rede-update"><span class="muted">${fmtDateTime(a.created_at)}</span>
          <b>${esc(a.action)}</b> — ${esc(a.actor_name || 'escola')}<br>${esc(a.details || '')}
          ${a.previous_report_text ? '<details><summary>Texto anterior do relatório</summary><textarea class="copy" readonly>' + esc(a.previous_report_text) + '</textarea></details>' : ''}</p>`).join('')
          || '<p class="muted">Sem registros de auditoria (rode o SQL atualizar-secretaria.sql para ativar).</p>'}` : ''}
        ${conselhoPhotosHtml(r.id, true)}
        <h4>Comunicação e retornos (${ups.length})</h4>
        ${ups.map(u => `<p class="rede-update"><span class="muted">${fmtDateTime(u.created_at)}</span>
          <b>${esc(PROTECTION_STATUS[u.status] || (u.kind === 'retorno' ? 'Retorno do Conselho' : 'Mensagem'))}</b>
          <span class="muted">— ${esc(u.author_name || 'escola')}</span>
          ${u.message ? '<br>' + esc(u.message) : ''}</p>`).join('') || '<p class="muted">Nenhum retorno registrado ainda.</p>'}
        <div class="row">
          <label style="flex:1">Novo status / retorno
            <select id="redeStatus-${r.id}">
              ${Object.entries(PROTECTION_STATUS).map(([v, l]) =>
                `<option value="${v}" ${r.status === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select></label>
        </div>
        <label>Mensagem / retorno do Conselho Tutelar
          <textarea id="redeMsg-${r.id}" placeholder="Ex.: Conselho confirmou recebimento; visita marcada para…"></textarea></label>
        <button data-rede-save="${r.id}">Registrar retorno / atualização</button>
        ${isSecretaria() ? '' : `<h4>🔎 Busca ativa deste aluno (${activeSearchOf(r.student_id).length})</h4>
        <p class="muted">A rede vê os <b>tópicos</b>; a observação escrita só aparece no portal
        da Proteção Social se você ligar “Aparecer para o Conselho Tutelar” no registro.</p>
        ${activeSearchOf(r.student_id).map(x => `<p>${activeSearchLine(x)}<br>
          <button class="secondary" data-rede-share="${x.id}" data-on="${x.share_with_protection ? 1 : 0}">
          ${x.share_with_protection ? '🛡 Retirar observação do Conselho' : '🛡 Aparecer para o Conselho Tutelar'}</button></p>`).join('')
          || '<p class="muted">Nenhum registro de busca ativa ainda.</p>'}
        <button class="secondary" data-rede-busca="${r.student_id}">🔎 Registrar conversa / retorno</button>`}
      </div></details>`; };
  const openRefs = refs.filter(r => !['resolvido','arquivado'].includes(r.status));
  const allUpdates = state.protectionUpdates || [];
  const presentToday = Array.isArray(state.protectionPresent) ? state.protectionPresent : [];
  const presentIds = new Set(presentToday.map(x => x.student_id));
  el.innerHTML = `<div class="card" id="rede-protecao"><h3>🛡 Portal da Rede de Proteção — Conselho Tutelar</h3>
    <p class="muted"><b>${BRAND_FULL}</b></p>
    <p class="muted">Como o portal dos responsáveis, mas da gestão: cada encaminhamento é um cartão
    com aluno, turma, situação e retornos. Organizados por turma; clique no aluno para abrir.
    Atualiza sozinho a cada 30 segundos (sem apagar o que você estiver digitando).
    Acesso: coordenação, ADM e secretaria. Editar fica em auditoria; excluir (lógico) é só coordenação/ADM e some do portal da Proteção Social.</p>
    <div class="grid">
      <div class="card"><div class="stat">${openRefs.length}</div>Encaminhamentos em aberto</div>
      <div class="card"><div class="stat">${refs.length}</div>Encaminhamentos no total</div>
      <div class="card"><div class="stat">${refs.filter(r => ['enviado_conselho','retorno'].includes(flowOf(r))).length}</div>📨 Enviados ao Conselho/Rede</div>
      <div class="card"><div class="stat">${presentToday.length}</div>✅ Presentes hoje</div>
      <div class="card"><div class="stat">${allUpdates.length}</div>Retornos / atualizações</div>
      <div class="card"><div class="stat">${refs.filter(r => r.status === 'resolvido').length}</div>Resolvidos 🎉</div>
    </div>
    <div class="card"><h4>Encaminhados por turma e faltas</h4>
      <table><tr><th>Turma</th><th>Encaminhados</th><th>Enviados</th><th>Presentes hoje</th><th>Faltas (soma)</th></tr>
      ${yearClasses.map(c => { const items = refs.filter(r => classOf(r)?.id === c.id);
        if (!items.length) return '';
        return `<tr><td><b>${esc(classLabel(c))}</b></td><td>${items.length}</td>
          <td>${items.filter(r => ['enviado_conselho','retorno'].includes(flowOf(r))).length}</td>
          <td>${items.filter(r => presentIds.has(r.student_id)).length}</td>
          <td>${items.reduce((x, r) => x + (r.absences_count ?? absencesOf(r.student_id).length), 0)}</td></tr>`; }).join('')
        || '<tr><td colspan="5">Nenhum encaminhamento.</td></tr>'}
      </table>
      <p class="muted">Painel interno (coordenação/ADM/secretaria). A rede externa continua
      vendo <b>somente os encaminhamentos enviados</b> — presença/chamada não vai para ela.</p>
    </div>
    <div class="card" id="rede-presentes"><h4>✅ Encaminhados ao Conselho PRESENTES hoje (${presentToday.length})</h4>
      ${presentToday.map(x => `<p><b>${esc(x.student_name || 'Aluno')}</b>
        <span class="muted">turma ${esc(x.class_name || '—')} · ${esc(PROTECTION_STATUS[x.referral_status] || x.referral_status)}</span>
        <button class="secondary" data-rede-busca="${x.student_id}">🔎 Conversar / registrar retorno</button></p>`).join('')
        || '<p class="muted">Nenhum encaminhado presente na chamada de hoje (ou a migração atualizar-protecao-social.sql ainda não rodou).</p>'}
    </div>
    ${(() => { const fila = refs.filter(inSecretariaQueue); return fila.length
      ? `<div class="card" id="fila-secretaria"><h4>🔴 Fila da secretaria (${fila.length})</h4>
        <p class="muted">${isSecretaria() ? 'Avisos encaminhados pela coordenação: abra para registrar o <b>ciente</b>, anexe fotos/documentos e marque <b>enviado ao Conselho</b>.'
          : 'Coordenação acompanha aqui a fila/status da secretaria.'}</p>
        ${fila.map(r => `<p><b>${esc(studentById(r.student_id)?.name || 'Aluno')}</b>
          <span class="muted">turma ${esc(classLabel(classOf(r)) || '—')}</span>
          <span class="badge ${flowOf(r) === 'encaminhado_secretaria' ? 'vermelha' : 'info'}">${esc(FLOW_STATUS[flowOf(r)] || flowOf(r))}</span>
          ${r.secretaria_ack_at ? '<span class="muted">ciente ' + esc(r.secretaria_ack_by_name || '') + ' ' + fmtDateTime(r.secretaria_ack_at) + '</span>' : ''}
          <button class="secondary" data-fila-open="${r.id}">Abrir</button></p>`).join('')}</div>` : ''; })()}
    <h4>Encaminhamentos por turma (${refs.length})</h4>
    <div class="row">
      <label style="flex:2">Filtrar por turma
        <select id="redeClass"><option value="">Todas as turmas</option>
        ${yearClasses.map(c => { const n = refs.filter(r => classOf(r)?.id === c.id).length;
          return `<option value="${c.id}" ${String(ui.protectionClassFilter) === String(c.id) ? 'selected' : ''}>${esc(classLabel(c))} — ${n} encaminhamento(s)</option>`; }).join('')}
        </select></label>
      <label style="flex:1">Status
        <select id="redeStatusFilter"><option value="">Todos</option>
        ${Object.entries(PROTECTION_STATUS).map(([v, l]) =>
          `<option value="${v}" ${ui.protectionStatusFilter === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></label>
      <button class="secondary" id="redeRefresh">↻ Atualizar agora</button>
      ${isAdmRole() && deletedRefs.length ? `<button class="secondary" id="redeDeleted">${showDeleted ? '← Voltar aos encaminhamentos' : '🗑 Excluídos / auditoria (' + deletedRefs.length + ')'}</button>` : ''}
    </div>
    ${groups.map(g => `<details ${g.items.length ? 'open' : ''}>
      <summary><b>Turma ${esc(classLabel(g.c))}</b> <span class="muted">— ${g.items.length} encaminhamento(s)</span></summary>
      ${g.items.map(refCard).join('') || '<p class="muted">Nenhum encaminhamento nesta turma.</p>'}
      </details>`).join('')}
    ${!ui.protectionClassFilter && orphans.length ? `<details open><summary><b>Sem turma no ano</b>
      <span class="muted">— ${orphans.length}</span></summary>${orphans.map(refCard).join('')}</details>` : ''}
    ${refs.length ? '' : '<p class="muted">Nenhum encaminhamento ainda. Gere o relatório em <b>Conselho Tutelar</b> e clique em “Confirmar e enviar para a Rede de Proteção”.</p>'}
  </div>`;
  $('#redeClass').onchange = e => { ui.protectionClassFilter = e.target.value; renderSchool(); };
  $('#redeStatusFilter').onchange = e => { ui.protectionStatusFilter = e.target.value; renderSchool(); };
  $('#redeRefresh').onclick = async () => { await loadData(); renderSchool(); toast('Rede de Proteção atualizada.'); };
  const rd = $('#redeDeleted');
  if (rd) rd.onclick = () => { ui.protectionShowDeleted = !ui.protectionShowDeleted; renderSchool(); };
  el.querySelectorAll('[data-rede-edit]').forEach(b => b.onclick = () => {
    const r = state.protectionReferrals.find(x => x.id === +b.dataset.redeEdit);
    if (!r) return;
    modal(`<h3>✏️ Editar relatório enviado — ${esc(studentById(r.student_id)?.name || 'aluno')}</h3>
      <p class="imp-alert">Este relatório <b>já foi enviado</b> ao Conselho/Rede. A edição vale na hora
      no portal da Proteção Social e fica registrada em <b>auditoria</b> (quem editou, quando e o texto anterior).</p>
      <label>Texto do relatório</label>
      <textarea id="redeEditTxt" class="copy" style="min-height:260px">${esc(r.report_text || '')}</textarea>
      <button id="redeEditSave">Salvar edição (com auditoria)</button>`);
    $('#redeEditSave').onclick = async () => {
      const txt = $('#redeEditTxt').value.trim();
      if (!txt) return toast('O relatório não pode ficar vazio.');
      if (txt === (r.report_text || '').trim()) return toast('Nada mudou no texto.');
      try {
        await patch('protection_referrals', '?id=eq.' + r.id,
          { report_text: txt, edited_at: new Date().toISOString(),
            edited_by_name: profile.name || profile.email,
            updated_at: new Date().toISOString() });
        await audit('Editou relatório do Conselho', studentById(r.student_id)?.name || '');
        closeModal(); ui.protectionOpenId = r.id;
        await loadData(); renderSchool();
        toast('Relatório editado e registrado em auditoria. ✏️');
      } catch (e) { toast('Não editou: ' + e.message + ' (rode o SQL atualizar-secretaria.sql)'); }
    };
  });
  el.querySelectorAll('[data-rede-del]').forEach(b => b.onclick = async () => {
    const r = state.protectionReferrals.find(x => x.id === +b.dataset.redeDel);
    if (!confirm('Excluir o relatório de ' + (studentById(r.student_id)?.name || 'aluno') +
      ' da Rede de Proteção?\n\nEle some da Rede e do portal da Proteção Social, mas fica guardado ' +
      'no histórico de auditoria da coordenação/ADM e pode ser restaurado.')) return;
    try {
      await patch('protection_referrals', '?id=eq.' + r.id,
        { deleted_at: new Date().toISOString(),
          deleted_by_name: profile.name || profile.email,
          updated_at: new Date().toISOString() });
      await audit('Excluiu relatório do Conselho', studentById(r.student_id)?.name || '');
      await loadData(); renderSchool();
      toast('Relatório excluído da Rede (guardado na auditoria). 🗑');
    } catch (e) { toast('Não excluiu: ' + e.message + ' (rode o SQL atualizar-secretaria.sql)'); }
  });
  el.querySelectorAll('[data-rede-restore]').forEach(b => b.onclick = async () => {
    const r = state.protectionReferrals.find(x => x.id === +b.dataset.redeRestore);
    try {
      await patch('protection_referrals', '?id=eq.' + r.id,
        { deleted_at: null, deleted_by_name: '', updated_at: new Date().toISOString() });
      await audit('Restaurou relatório do Conselho', studentById(r.student_id)?.name || '');
      ui.protectionShowDeleted = false; ui.protectionOpenId = r.id;
      await loadData(); renderSchool(); toast('Relatório restaurado para a Rede. ↩');
    } catch (e) { toast(e.message); }
  });
  el.querySelectorAll('[data-rede-busca]').forEach(b => b.onclick = () =>
    buscaAtivaModal(+b.dataset.redeBusca));
  el.querySelectorAll('[data-rede-share]').forEach(b => b.onclick = async () => {
    const on = b.dataset.on !== '1';
    try {
      await patch('active_search_records', '?id=eq.' + b.dataset.redeShare,
        { share_with_protection: on,
          shared_by_name: on ? (profile.name || profile.email) : '',
          shared_at: on ? new Date().toISOString() : null,
          updated_at: new Date().toISOString() });
      await loadData(); renderSchool();
      toast(on ? 'Observação liberada para o Conselho Tutelar.' : 'Observação retirada do Conselho.');
    } catch (e) { toast(e.message); }
  });
  el.querySelectorAll('[data-rede-copy]').forEach(b => b.onclick = () =>
    copyText($('#redeTxt-' + b.dataset.redeCopy).value));
  bindConselhoPhotos(el, renderSchool);
  el.querySelectorAll('[data-rede-save]').forEach(b => b.onclick = async () => {
    const id = +b.dataset.redeSave;
    const status = $('#redeStatus-' + id).value;
    const message = $('#redeMsg-' + id).value.trim();
    try {
      b.disabled = true;
      await insert('protection_updates', [{ referral_id: id,
        kind: status === 'enviado' ? 'mensagem' : 'retorno', status, message,
        author_id: profile.id, author_name: profile.name || profile.email }]);
      await patchAdaptive('protection_referrals', '?id=eq.' + id,
        { status, flow_status: 'retorno', updated_at: new Date().toISOString() }, ['flow_status']);
      ui.protectionOpenId = id;
      await loadData(); renderSchool(); toast('Retorno registrado na Rede de Proteção. 🛡');
    } catch (e) { b.disabled = false; toast(e.message); }
  });
  el.querySelectorAll('[data-fila-open]').forEach(b => b.onclick = () => {
    ui.protectionOpenId = +b.dataset.filaOpen; renderSchool();
    setTimeout(() => document.querySelector('#rede-protecao')?.scrollIntoView({ behavior: 'smooth' }), 50);
  });
  el.querySelectorAll('[data-flow]').forEach(b => b.onclick = async () => {
    const [id, flow] = b.dataset.flow.split(':');
    const r = state.protectionReferrals.find(x => x.id === +id); if (!r) return;
    if (flow === 'enviado_conselho' && !confirm('Marcar como ENVIADO ao Conselho Tutelar/Rede? A partir daí a Proteção Social enxerga o caso e os anexos.')) return;
    try {
      b.disabled = true;
      const body = { flow_status: flow, updated_at: new Date().toISOString() };
      if (flow === 'enviado_conselho') {
        body.status = 'enviado'; body.sent_conselho_at = new Date().toISOString();
        body.sent_conselho_by_name = profile.name || profile.email;
      }
      const { removed } = await patchAdaptive('protection_referrals', '?id=eq.' + id, body,
        ['flow_status','sent_conselho_at','sent_conselho_by_name']);
      if (removed.length) return toast('Fluxo não ativado no banco: rode o SQL atualizar-fluxo-secretaria-lgpd.sql.');
      try { await insert('protection_updates', [{ referral_id: +id, kind: 'status',
        status: flow === 'enviado_conselho' ? 'enviado' : r.status,
        message: 'Fluxo: ' + (FLOW_STATUS[flow] || flow) + ' — ' + (profile.name || profile.email),
        author_id: profile.id, author_name: profile.name || profile.email }]); } catch {}
      await audit('Fluxo secretaria', (studentById(r.student_id)?.name || '') + ' → ' + flow);
      ui.protectionOpenId = +id; await loadData(); renderSchool();
      toast(FLOW_STATUS[flow] || flow);
    } catch (e) { b.disabled = false; toast(dbErrorPT(e)); }
  });
  // Ciente da secretaria ao abrir o encaminhamento da fila.
  if (isSecretaria()) {
    el.querySelectorAll('details.rede-ref').forEach(d => {
      d.addEventListener('toggle', async () => {
        if (!d.open) return;
        const btn = d.querySelector('[data-flow]');
        if (!btn) return;
        const id = +btn.dataset.flow.split(':')[0];
        const r = state.protectionReferrals.find(x => x.id === id);
        if (!r || r.secretaria_ack_at || !inSecretariaQueue(r)) return;
        r.secretaria_ack_at = new Date().toISOString(); // evita duplicar
        try {
          await patchAdaptive('protection_referrals', '?id=eq.' + id, {
            secretaria_ack_at: r.secretaria_ack_at, secretaria_ack_by: profile.id,
            secretaria_ack_by_name: profile.name || profile.email,
            flow_status: flowOf(r) === 'encaminhado_secretaria' ? 'ciente_secretaria' : flowOf(r),
            updated_at: new Date().toISOString() },
            ['secretaria_ack_at','secretaria_ack_by','secretaria_ack_by_name','flow_status']);
          await audit('Ciente secretaria', studentById(r.student_id)?.name || '');
          toast('👁 Ciente registrado: ' + (profile.name || profile.email) + '.');
          ui.protectionOpenId = id; await loadData(); renderSchool();
        } catch {}
      });
    });
    // Se já abriu direto na fila (botão Abrir), registra o ciente.
    const openRef = state.protectionReferrals.find(r => r.id === ui.protectionOpenId);
    if (openRef && inSecretariaQueue(openRef) && !openRef.secretaria_ack_at) {
      const d = el.querySelector('details.rede-ref[open]');
      if (d) d.dispatchEvent(new Event('toggle'));
    }
  }
  // Tempo real prático: recarrega a cada 30s se ninguém estiver digitando.
  clearTimeout(window.__redeTimer);
  window.__redeTimer = setTimeout(async () => {
    if (ui.view !== 'redeprotecao' || !schoolSession) return;
    const tag = document.activeElement?.tagName;
    if (['TEXTAREA', 'INPUT', 'SELECT'].includes(tag)) {
      // Não apaga o que está digitando: só reagenda a próxima checagem.
      clearTimeout(window.__redeTimer);
      window.__redeTimer = setTimeout(() => { if (ui.view === 'redeprotecao') renderSchool(); }, 30000);
      return;
    }
    try { await loadData(); if (ui.view === 'redeprotecao') renderSchool(); } catch {}
  }, 30000);
}

/* ---------- Portal da Proteção Social (rede externa) ----------
   Igual ao portal dos responsáveis, mas da rede: SOMENTE os casos
   encaminhados pela escola. O banco (RLS/views) garante o corte;
   aqui nem carregamos alunos/turmas da escola. */
function renderProtection() {
  topbar((profile.name || profile.email) + ' — Rede proteção');
  setupHamburger([['Casos encaminhados', '#prot-casos', true], ['Sair', '__logout', false]]);
  const el = $('#app');
  if (!Array.isArray(state.protectionReferrals)) {
    el.innerHTML = `<div class="card"><h3>🛡 Portal da Proteção Social</h3>
      <p class="imp-alert"><b>Falta ativar no banco:</b> a escola precisa rodar o SQL
      <b>atualizar-protecao-social.sql</b> no Supabase. Depois, atualize a página.</p>
      <button onclick="logout()">Sair</button></div>`;
    return;
  }
  const caseOf = sid => (state.protectionCaseStudents || []).find(x => x.student_id === sid);
  const refs = state.protectionReferrals;
  const updatesOf = id => (state.protectionUpdates || []).filter(u => u.referral_id === id)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const groups = new Map();
  refs.forEach(r => {
    const c = caseOf(r.student_id);
    const key = c?.class_name || 'Sem turma';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  });
  const refCard = r => { const c = caseOf(r.student_id); const ups = updatesOf(r.id);
    return `<details class="rede-ref" ${ui.protectionOpenId === r.id ? 'open' : ''}>
      <summary><b>${esc(c?.student_name || 'Aluno')}</b>
        <span class="muted">turma ${esc(c?.class_name || '—')}${c?.grade ? ' · ' + esc(c.grade) : ''}</span>
        <span class="badge ${r.status === 'resolvido' ? 'ok' : r.status === 'arquivado' ? 'info' : 'laranja'}">${esc(PROTECTION_STATUS[r.status] || r.status)}</span>
        <span class="muted">enviado em ${fmtDateTime(r.created_at)} · ${r.absences_count ?? '—'} falta(s)
        (${r.unjustified_count ?? '—'} não justificada(s))</span></summary>
      <div class="rede-body">
        <p class="muted">Período do relatório: ${fmtDate(r.period_from)} a ${fmtDate(r.period_to)}</p>
        <label>Relatório da escola</label>
        <textarea class="copy" readonly>${esc(r.report_text || '')}</textarea>
        ${conselhoPhotosHtml(r.id, false)}
        <h4>Comunicação escola ↔ rede (${ups.length})</h4>
        ${ups.map(u => `<p class="rede-update"><span class="muted">${fmtDateTime(u.created_at)}</span>
          <b>${esc(PROTECTION_STATUS[u.status] || (u.kind === 'retorno' ? 'Retorno' : 'Mensagem'))}</b>
          <span class="muted">— ${esc(u.author_name || 'escola')}</span>
          ${u.message ? '<br>' + esc(u.message) : ''}</p>`).join('')
          || '<p class="muted">Nenhuma mensagem ainda.</p>'}
        <div class="row"><label style="flex:1">Atualizar status
          <select id="protStatus-${r.id}">
            ${Object.entries(PROTECTION_STATUS).map(([v, l]) =>
              `<option value="${v}" ${r.status === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select></label></div>
        <label>Responder à escola / registrar retorno
          <textarea id="protMsg-${r.id}" placeholder="Ex.: recebido; visita marcada para…"></textarea></label>
        <button data-prot-save="${r.id}">Enviar retorno</button>
      </div></details>`; };
  el.innerHTML = `<div class="card" id="prot-casos">
    <h3>🛡 Portal da Rede de Proteção — casos encaminhados (${refs.length})</h3>
    <p class="muted">Você vê <b>somente os encaminhamentos do Conselho Tutelar enviados</b> pela escola. Sem chamadas, informativos, calendário ou outros documentos da escola.
    Responda em cada caso; a coordenação vê o retorno na hora. Atualiza sozinho a cada 30 segundos.</p>
    <div class="grid">
      <div class="card"><div class="stat">${refs.filter(r => !['resolvido','arquivado'].includes(r.status)).length}</div>Em aberto</div>
      <div class="card"><div class="stat">${refs.length}</div>Encaminhamentos</div>
      <div class="card"><div class="stat">${refs.filter(r => r.status === 'resolvido').length}</div>Resolvidos 🎉</div>
    </div>
    ${[...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, items]) =>
      `<details open><summary><b>Turma ${esc(name)}</b>
       <span class="muted">— ${items.length} caso(s)</span></summary>
       ${items.map(refCard).join('')}</details>`).join('')
      || '<p class="muted">Nenhum caso encaminhado ainda. Quando a escola enviar pelo Conselho Tutelar, aparece aqui.</p>'}
    <button class="secondary" id="protRefresh">↻ Atualizar agora</button>
  </div>`;
  bindConselhoPhotos(el, renderProtection);
  $('#protRefresh').onclick = async () => {
    await loadProtectionData(); renderProtection(); toast('Casos atualizados.');
  };
  el.querySelectorAll('[data-prot-save]').forEach(b => b.onclick = async () => {
    const id = +b.dataset.protSave;
    const status = $('#protStatus-' + id).value;
    const message = $('#protMsg-' + id).value.trim();
    try {
      b.disabled = true;
      await insert('protection_updates', [{ referral_id: id, kind: 'retorno',
        status, message, author_id: profile.id,
        author_name: (profile.name || profile.email) + ' (Rede proteção)' }]);
      await patch('protection_referrals', '?id=eq.' + id,
        { status, updated_at: new Date().toISOString() });
      ui.protectionOpenId = id;
      await loadProtectionData(); renderProtection();
      toast('Retorno enviado à escola. 🛡');
    } catch (e) { b.disabled = false; toast(e.message); }
  });
  clearTimeout(window.__redeTimer);
  window.__redeTimer = setTimeout(async () => {
    if (!isProtecao() || !schoolSession) return;
    const tag = document.activeElement?.tagName;
    if (['TEXTAREA', 'INPUT', 'SELECT'].includes(tag)) {
      clearTimeout(window.__redeTimer);
      window.__redeTimer = setTimeout(() => { if (isProtecao()) renderProtection(); }, 30000);
      return;
    }
    try { await loadProtectionData(); if (isProtecao()) renderProtection(); } catch {}
  }, 30000);
}

/* ---------- Atestados (doença + anexo) ---------- */
function viewAtestados(el) {
  if (!isCadastroRole()) { el.innerHTML = '<div class="card">Atestados é só para coordenação, ADM e secretaria.</div>'; return; }
  const yearClasses = sortClasses(state.classes.filter(c => c.year === ui.year && classInUnit(c) && !isSpecial(c)));
  // Somente justificadas no portal COM anexo. Doente sem anexo NÃO entra.
  const items = state.events.filter(e => e.kind === 'justificativa' &&
      e.attachment_path && studentInUnit(e.student_id))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const classOf = j => studentClass(j.student_id).c;
  const groups = yearClasses.map(c => ({ c, items: items.filter(j => classOf(j)?.id === c.id) }))
    .filter(g => !ui.atestadoClassFilter || String(g.c.id) === String(ui.atestadoClassFilter));
  const orphans = items.filter(j => !classOf(j));
  const statusOf = j => j.atestado_status === 'conferido'
    ? '<span class="badge ok">✅ Conferido</span>'
    : '<span class="badge laranja">⏳ Aguardando conferência do original</span>';
  const row = j => { const st = studentById(j.student_id);
    return `<tr><td><a href="#" data-hist="${j.student_id}">${esc(st?.name || 'aluno')}</a></td>
      <td>${fmtDate(j.ref_date)}</td><td>${fmtDateTime(j.created_at)}</td>
      <td>${esc(j.reason || '—')}</td><td>${esc(j.message || '—')}</td>
      <td>${j.attachment_path ? attachmentBtn(j) : '<span class="muted">sem anexo</span>'}</td>
      <td>${statusOf(j)}${j.atestado_reviewed_by ? '<br><span class="muted">' + esc(j.atestado_reviewed_by) + '</span>' : ''}</td>
      <td><button class="secondary" data-atestado-conf="${j.id}" data-next="${j.atestado_status === 'conferido' ? '' : 'conferido'}">
        ${j.atestado_status === 'conferido' ? 'Desfazer conferência' : 'Marcar conferido'}</button></td></tr>`; };
  const table = list => `<div class="imp-scroll"><table>
    <tr><th>Aluno</th><th>Falta de</th><th>Enviada em</th><th>Motivo</th><th>Texto</th><th>Atestado/anexo</th><th>Status</th><th></th></tr>
    ${list.map(row).join('')}</table></div>`;
  el.innerHTML = `<div class="card" id="atestados"><h3>🩺 Atestados — justificadas no portal com anexo (${items.length})</h3>
    <p class="muted">Só entram justificativas do portal dos responsáveis <b>com atestado/documento anexado</b>,
    organizadas por turma. Justificativa de doença <b>sem anexo não aparece aqui</b> (fica nas justificativas por turma).
    Mesmo com anexo, o original deve ser levado à secretaria — confira e marque.</p>
    <div class="row"><label style="flex:2">Filtrar por turma
      <select id="atClass"><option value="">Todas as turmas</option>
      ${yearClasses.map(c => { const n = items.filter(j => classOf(j)?.id === c.id).length;
        return `<option value="${c.id}" ${String(ui.atestadoClassFilter) === String(c.id) ? 'selected' : ''}>${esc(classLabel(c))} — ${n} atestado(s)</option>`; }).join('')}
      </select></label></div>
    ${groups.map(g => `<details ${g.items.length ? 'open' : ''}>
      <summary><b>Turma ${esc(classLabel(g.c))}</b> <span class="muted">— ${g.items.length} atestado(s)</span></summary>
      ${g.items.length ? table(g.items) : '<p class="muted">Nenhum atestado nesta turma.</p>'}
      </details>`).join('')}
    ${!ui.atestadoClassFilter && orphans.length ? `<details open><summary><b>Sem turma no ano</b>
      <span class="muted">— ${orphans.length}</span></summary>${table(orphans)}</details>` : ''}
    ${items.length ? '' : '<p class="muted">Nenhuma justificativa com anexo ainda.</p>'}
  </div>`;
  $('#atClass').onchange = e => { ui.atestadoClassFilter = e.target.value; renderSchool(); };
  el.querySelectorAll('[data-atestado-conf]').forEach(b => b.onclick = async () => {
    try {
      await patch('guardian_events', '?id=eq.' + b.dataset.atestadoConf, {
        atestado_status: b.dataset.next,
        atestado_reviewed_by: b.dataset.next ? (profile.name || profile.email) : '',
        atestado_reviewed_at: b.dataset.next ? new Date().toISOString() : null });
      await loadData(); renderSchool();
      toast(b.dataset.next ? 'Atestado marcado como conferido. ✅' : 'Conferência desfeita.');
    } catch (e) { toast('Não salvou: rode o SQL atualizar-rede-protecao.sql no Supabase. (' + e.message + ')'); }
  });
  bindAtestadoButtons(el);
}

function viewInformativos(el) {
  const students = ui.classId ? classStudents(ui.classId) : [];
  el.innerHTML = `<div class="card"><h3>Novo informativo</h3>
    <label>Título</label><input id="nTitle">
    <label>Texto</label><textarea id="nBody"></textarea>
    <label>Enviar para</label>
    <select id="nScope"><option value="todos">Todos os responsáveis</option>
      <option value="turma">Turma selecionada</option><option value="aluno">Um aluno da turma</option></select>
    <label>Aluno (se for individual)</label>
    <select id="nStudent">${students.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
    <button id="nSave">Enviar informativo</button></div>
  <div class="card"><h3>Informativos enviados</h3>
    ${state.notices.map(n => `<p><b>${esc(n.title)}</b> <span class="muted">${fmtDate(n.created_at?.slice(0,10))} · ${esc(n.scope)}</span><br>${esc(n.body)}</p>`).join('') || '<p class="muted">Nenhum.</p>'}
  </div>`;
  $('#nSave').onclick = async () => {
    const scope = $('#nScope').value;
    try {
      await insert('notices', [{ title: $('#nTitle').value, body: $('#nBody').value, scope,
        class_id: scope === 'turma' ? ui.classId : null,
        student_id: scope === 'aluno' ? +$('#nStudent').value : null,
        created_by: profile.name || profile.email }]);
      await loadData(); renderSchool(); toast('Informativo enviado ao portal.');
    } catch (e) { toast(e.message); }
  };
}

function viewCalendario(el) {
  const yearClasses = sortClasses(state.classes.filter(c => c.year === ui.year));
  el.innerHTML = `<div class="card" id="g-calendario"><h3>Calendário escolar</h3>
    <p class="muted">${FREQ_RULE}</p>
    ${isAdmRole() ? `<div class="row">
      <label>Data <input type="date" id="calDate" value="${ui.date}"></label>
      <label>Título <input id="calTitle" placeholder="Ex.: Prova de bloco — Linguagens"></label>
      <label>Tipo <select id="calType"><option value="prova">Prova</option><option value="letivo">Dia letivo</option>
      <option value="evento">Evento</option><option value="feriado">Feriado</option>
      <option value="recesso">Recesso</option></select></label>
      <label>Turma <select id="calClass"><option value="">Todas as turmas</option>
        ${yearClasses.map(c => `<option value="${c.id}" ${c.id === ui.classId ? 'selected' : ''}>${esc(classLabel(c))}</option>`).join('')}</select></label>
      <label>Quantidade de aulas no dia <input type="number" id="calLessons" min="0" max="20" placeholder="Ex.: 5"></label>
    </div>
    <label>Prova de bloco / área — clique (preenche título e disciplina)</label>
    <div class="chips">${EXAM_AREAS.map(a => `<button type="button" class="chip" data-cal-area="${esc(a)}">${esc(a)}</button>`).join('')}</div>
    <label>Disciplina / detalhe <input id="calSubject" placeholder="Ex.: Português, História, SAEB, Eletiva Robótica…"></label>
    <button id="calSave">Adicionar ao calendário</button>` : ''}
    <table><tr><th>Data</th><th>Título</th><th>Tipo</th><th>Área/disciplina</th><th>Turma</th><th>Aulas no dia</th><th></th></tr>
    ${[...state.calendar].sort((a,b)=>String(a.date).localeCompare(String(b.date))).map(c => `<tr><td>${fmtDate(c.date)}</td><td>${esc(c.title)}</td><td>${esc(c.type)}</td>
      <td>${esc(c.subject || '')}</td><td>${c.class_id ? esc(classLabel(classById(c.class_id))) : 'Todas'}</td><td>${c.lessons ?? '—'}</td>
      <td>${isAdmRole() ? `<button class="secondary" data-cal-del="${c.id}">Excluir</button>` : ''}</td></tr>`).join('')}
    </table></div>`;
  if (isAdmRole()) {
    let area = '';
    el.querySelectorAll('[data-cal-area]').forEach(ch => ch.onclick = () => {
      el.querySelectorAll('[data-cal-area]').forEach(x => x.classList.remove('on'));
      ch.classList.add('on'); area = ch.dataset.calArea;
      $('#calType').value = area === 'Eletivas' ? 'evento' : 'prova';
      if (!$('#calSubject').value.trim()) $('#calSubject').value = area;
      if (!$('#calTitle').value.trim())
        $('#calTitle').value = area === 'Prova externa' ? 'Prova externa'
          : area === 'Eletivas' ? 'Eletivas' : 'Prova de bloco — ' + area;
    });
    $('#calSave').onclick = async () => {
      try {
        const row = { date: $('#calDate').value,
          title: $('#calTitle').value.trim() || (area ? 'Prova de bloco — ' + area : 'Evento'),
          type: $('#calType').value, subject: $('#calSubject').value.trim() || area,
          class_id: $('#calClass').value ? +$('#calClass').value : null };
        if ($('#calLessons').value !== '') row.lessons = +$('#calLessons').value;
        try { await insert('calendar_events', [row]); }
        catch (e) { if (!/lessons|class_id/.test(e.message)) throw e;
          delete row.lessons; delete row.class_id; await insert('calendar_events', [row]);
          toast('Salvo sem aulas/turma: rode o SQL de atualização no Supabase.'); }
        await audit('Calendário', row.title + ' em ' + row.date);
        await loadData(); renderSchool(); toast('Adicionado ao calendário.');
      } catch (e) { toast(e.message); }
    };
    el.querySelectorAll('[data-cal-del]').forEach(b => b.onclick = async () => {
      await del('calendar_events', '?id=eq.' + b.dataset.calDel); await loadData(); renderSchool();
    });
  }
}

/* ---------- Importação inteligente ----------
   Reconhece tabela com cabeçalho (qualquer ordem de colunas), tabela sem
   cabeçalho (classifica cada campo pelo formato), CSV com aspas, tabulação,
   barra vertical e texto corrido rotulado ("Aluno: ...; Matrícula: ...").
   Nada é salvo sem a tela de conferência. */
const IMP_LABELS = [
  ['call_number', /^(n[ºo°.]?|numero|chamada|n[ºo°.]?\s*(de\s*)?chamada|ordem)$/],
  ['name', /^(aluno|aluna|nome|nome\s*(do|da)?\s*(aluno|aluna|estudante)|estudante)$/],
  ['enrollment', /^(matricula|matr|registro|ra|codigo|inscricao)$/],
  ['cpf', /^(cpf\s*(do|da)?\s*(aluno|aluna|estudante)?|cpf\s*aluno)$/],
  ['birth_date', /^(nascimento|data\s*(de\s*)?nascimento|nasc|dt\.?\s*nasc\.?|aniversario)$/],
  ['guardian_name', /^(responsavel|nome\s*(do|da)?\s*responsavel|mae|pai|responsavel\s*legal|encarregado)$/],
  ['guardian_cpf', /^(cpf\s*(do|da)?\s*(responsavel|mae|pai)|cpf\s*resp\.?)$/],
  ['guardian_phone', /^(telefone|celular|whatsapp|whats|fone|contato|tel\.?|telefone\s*(do|da)?\s*responsavel)$/],
  ['guardian_email', /^(e-?mail|email\s*(do|da)?\s*responsavel)$/],
  ['address', /^(endereco|rua|logradouro|moradia|residencia)$/],
  ['situation', /^(situacao|status|condicao)$/],
  ['class_name', /^(turma|serie|classe)$/],
];
const impNorm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim().replace(/[:.]$/, '');
function impLabelField(cell) {
  const n = impNorm(cell);
  for (const [field, re] of IMP_LABELS) if (re.test(n)) return field;
  return null;
}
function impSplitLine(line) {
  // Divide respeitando aspas; delimitador: tab, ;, |, vírgula (CSV) ou 2+ espaços.
  const has = re => re.test(line);
  let delim = null;
  if (has(/\t/)) delim = '\t';
  else if (has(/;/)) delim = ';';
  else if (has(/\|/)) delim = '|';
  else if (has(/,/)) delim = ',';
  if (!delim) return line.split(/\s{2,}/).map(p => p.trim()).filter(Boolean);
  const parts = []; let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted; }
    else if (ch === delim && !quoted) { parts.push(cur); cur = ''; }
    else cur += ch;
  }
  parts.push(cur);
  return parts.map(p => p.trim()).filter(p => p !== '');
}
const impDigits = s => String(s || '').replace(/\D/g, '');
function cpfValido(cpf) {
  const d = impDigits(cpf);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const t of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < t; i++) sum += +d[i] * (t + 1 - i);
    if ((sum * 10) % 11 % 10 !== +d[t]) return false;
  }
  return true;
}
function impDate(v) {
  let m = String(v).match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = String(v).match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return '';
}
function impSituation(v) {
  const n = impNorm(v);
  if (/transferid/.test(n)) return 'transferido';
  if (/evadid|abandon/.test(n)) return 'evadido';
  if (/remanejad/.test(n)) return 'remanejado';
  if (/cursando|ativo|matriculad/.test(n)) return 'cursando';
  return '';
}
const impEmptyRow = () => ({ call_number: '', name: '', enrollment: '', cpf: '', guardian_name: '',
  guardian_cpf: '', guardian_phone: '', guardian_email: '', birth_date: '', address: '',
  situation: 'cursando', class_name: '' });
function impFinish(row) {
  if (row.birth_date) row.birth_date = impDate(row.birth_date) || row.birth_date;
  const sit = impSituation(row.situation); if (sit) row.situation = sit;
  if (!row.call_number && row.enrollment) {
    const m = row.enrollment.match(/(\d{1,3})$/); if (m) row.call_number = String(+m[1]);
  }
  return row;
}
function impClassify(parts) {
  const row = impEmptyRow();
  const names = [], cpfs = [];
  parts.forEach((p, idx) => {
    const d = impDigits(p);
    if (/^[\w.+-]+@[\w-]+\.[\w.]+$/.test(p)) row.guardian_email = p;
    else if (/^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/.test(p) || (d.length === 11 && /^[\d.\-\s]+$/.test(p) && p.includes('.'))) cpfs.push({ v: p, idx });
    else if (impSituation(p) && p.split(/\s+/).length <= 2) row.situation = impSituation(p);
    else if (impDate(p)) row.birth_date = impDate(p);
    else if (/^\(?\d{2}\)?\s?9?\d{4}-?\d{4}$/.test(p) || (/^\+?[\d\s()-]+$/.test(p) && d.length >= 10 && d.length <= 13)) row.guardian_phone = p;
    else if (/^\d{4}-?\d{4}$/.test(p) && !row.guardian_phone) row.guardian_phone = p;
    else if (/^(rua|av\.?|avenida|travessa|estrada|rodovia|beco|alameda|praca|quadra|lote)\b/i.test(impNorm(p)) ||
             /\b(cep|bairro)\b/i.test(p) || /\/[A-Z]{2}$/.test(p) || /,\s*\d{1,5}\b/.test(p) && names.length >= 2) {
      row.address = row.address ? row.address + ', ' + p : p;
    }
    else if (/^\d{1,3}$/.test(p) && !row.call_number && !names.length) row.call_number = p;
    else if (/^[A-Za-z]{0,4}\d[\w-]*$/.test(p) && /\d/.test(p) && /[A-Za-z]/.test(p) && !row.enrollment) row.enrollment = p;
    else if (/^\d{5,}$/.test(p) && !row.enrollment) row.enrollment = p;
    else if (/^(turma\s*)?\d{1,2}\s*[A-Za-z]$/.test(p) && names.length) row.class_name = p.replace(/^turma\s*/i, '').replace(/\s/g, '').toUpperCase();
    else names.push({ v: p, idx });
  });
  // "1 Nome do Aluno" numa parte só
  if (names.length && !row.call_number) {
    const m = names[0].v.match(/^(\d{1,3})[\s.\-–]+(.+)$/);
    if (m) { row.call_number = m[1]; names[0].v = m[2]; }
  }
  if (names[0]) row.name = names[0].v;
  if (names[1]) row.guardian_name = names[1].v;
  if (names.length > 2 && !row.address) row.address = names.slice(2).map(n => n.v).join(', ');
  else if (names.length > 2 && row.address) row.address += ', ' + names.slice(2).map(n => n.v).join(', ');
  // CPFs: dois = aluno depois responsável (ordem da tabela);
  // um só = responsável se veio depois do nome do responsável, senão aluno/responsável pelo contexto
  if (cpfs.length >= 2) { row.cpf = cpfs[0].v; row.guardian_cpf = cpfs[1].v; }
  else if (cpfs.length === 1) {
    if (names[1] && cpfs[0].idx > names[1].idx) row.guardian_cpf = cpfs[0].v;
    else if (row.guardian_name || row.guardian_phone || row.guardian_email) row.guardian_cpf = cpfs[0].v;
    else row.cpf = cpfs[0].v;
  }
  return impFinish(row);
}
function impLabeledBlocks(text) {
  // Texto corrido rotulado: "Aluno: X; Matrícula: Y; Responsável: Z..."
  // Blocos separados por linha em branco ou por novo "Aluno:/Nome:".
  if (!/(aluno|nome|matr[ií]cula|respons[aá]vel)\s*:/i.test(text)) return null;
  const labelRe = /(n[ºo°.]?\s*(?:de\s*)?chamada|chamada|aluno|aluna|nome(?:\s+do\s+aluno)?|matr[ií]cula|cpf\s+(?:do\s+)?(?:aluno|respons[aá]vel|m[aã]e|pai)|cpf|nascimento|data\s+de\s+nascimento|respons[aá]vel|m[aã]e|pai|telefone|celular|whatsapp|e-?mail|endere[cç]o|situa[cç][aã]o|turma|s[eé]rie)\s*(?::|[-–])\s*/gi;
  const blocks = text.split(/\n\s*\n/).filter(b => b.trim());
  const rows = [];
  for (const block of blocks) {
    // dentro do bloco, cada novo "Aluno:" começa outro aluno
    const starts = [...block.matchAll(/(?:^|\n)\s*(?:aluno|aluna|nome)\s*:/gi)].map(m => m.index);
    const chunks = starts.length > 1
      ? starts.map((s, i) => block.slice(s, starts[i + 1] ?? block.length))
      : [block];
    for (const chunk of chunks) {
      const row = impEmptyRow(); let found = 0;
      const matches = [...chunk.matchAll(labelRe)];
      matches.forEach((m, i) => {
        const field = impLabelField(m[1].replace(/\s+/g, ' ')) ||
          (impNorm(m[1]) === 'cpf' ? (row.cpf ? 'guardian_cpf' : 'cpf') : null);
        if (!field) return;
        let val = chunk.slice(m.index + m[0].length, matches[i + 1]?.index ?? chunk.length)
          .trim().replace(/[;|]+$/g, '').trim();
        if (field === 'birth_date') val = impDate(val) || val;
        if (field === 'situation') val = impSituation(val) || val;
        if (val) { row[field] = val; found++; }
      });
      if (found >= 2 && (row.name || row.enrollment)) rows.push(impFinish(row));
    }
  }
  return rows.length ? rows : null;
}
function parseImportText(text) {
  const raw = String(text || '');
  let detectedClass = '';
  const titleMatch = raw.match(/turma\s*[:\-]?\s*(\d{1,2}\s*[A-Za-z])\b/i);
  if (titleMatch) detectedClass = titleMatch[1].replace(/\s/g, '').toUpperCase();
  const labeled = impLabeledBlocks(raw);
  if (labeled) { labeled.detectedClass = detectedClass; return labeled; }
  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const rows = [];
  let headerMap = null;
  for (const line of lines) {
    const parts = impSplitLine(line);
    if (parts.length < 2) continue;
    const fields = parts.map(impLabelField);
    const known = fields.filter(Boolean).length;
    if (known >= 3 || (known >= 2 && fields.includes('name'))) { headerMap = fields; continue; }
    let row;
    if (headerMap && parts.length >= 2) {
      row = impEmptyRow();
      parts.forEach((p, i) => {
        const f = headerMap[i];
        if (f && p) row[f] = f === 'birth_date' ? (impDate(p) || p)
          : f === 'situation' ? (impSituation(p) || p) : p;
        else if (!f && p && !row.address && /^(rua|av\.?|avenida)\b/i.test(impNorm(p))) row.address = p;
      });
      // completa pelo formato o que o cabeçalho não cobriu
      const extra = impClassify(parts);
      for (const k of Object.keys(row)) if (!row[k] && extra[k]) row[k] = extra[k];
      row = impFinish(row);
    } else {
      row = impClassify(parts);
    }
    if (row.class_name && !detectedClass) detectedClass = row.class_name;
    if (row.name || row.enrollment) rows.push(row);
  }
  rows.detectedClass = detectedClass;
  return rows;
}
async function extractPdfText(file) {
  // Leitura automática de PDF com PDF.js (biblioteca pública): extrai o texto
  // com posição, agrupa por linha da página e separa as colunas com ";",
  // para tabelas largas (lista completa da turma) virarem uma linha por aluno.
  try {
    const pdfjs = await import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.2.67/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.2.67/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const lines = [];
    for (let pno = 1; pno <= doc.numPages; pno++) {
      const page = await doc.getPage(pno);
      const tc = await page.getTextContent();
      const rows = new Map();
      for (const item of tc.items) {
        const y = Math.round(item.transform[5] / 3) * 3;
        if (!rows.has(y)) rows.set(y, []);
        rows.get(y).push({ x: item.transform[4], str: item.str });
      }
      [...rows.entries()].sort((a, b) => b[0] - a[0]).forEach(([, cells]) => {
        const line = cells.sort((a, b) => a.x - b.x).map(c => c.str.trim()).filter(Boolean).join('; ');
        if (line) lines.push(line);
      });
    }
    return lines.join('\n');
  } catch (e) {
    return '';
  }
}
function viewImportar(el) {
  if (!isCadastroRole()) { el.innerHTML = '<div class="card">Importação é só do ADM/coordenação/secretaria.</div>'; return; }
  if (isSpecial(classById(ui.classId))) {
    el.innerHTML = `<div class="card"><h3>⭐ ${esc(classById(ui.classId)?.name)} é turma especial</h3>
      <p>Importação cadastra aluno na <b>turma regular</b>. Selecione a turma regular do aluno no seletor do topo, importe lá,
      e depois adicione o aluno à turma especial em <b>Gerenciar alunos</b> (na Chamada da especial ou no Painel).</p></div>`;
    return;
  }
  el.innerHTML = `<div class="card"><h3>Importar alunos para ${esc(classById(ui.classId)?.name || '—')}</h3>
    <p class="muted">Cole a lista como vier: tabela com ou sem cabeçalho, CSV, tabulação ou texto rotulado (Aluno: …; Matrícula: …). A leitura identifica cada campo e você confere tudo antes de salvar
    ou envie um <b>PDF com texto</b>. PDF escaneado (foto) não tem texto: cole o texto manualmente.</p>
    <label>Arquivo PDF</label><input type="file" id="impFile" accept="application/pdf">
    <label>Ou cole o texto</label><textarea id="impText" class="copy" placeholder="1&#9;Ana Clara Exemplo&#9;EX2026A001&#9;Mariana Exemplo Souza&#9;000.000.000-00&#9;(00) 90000-0000"></textarea>
    <button id="impParse">Ler e conferir</button>
    <div id="impResult"></div></div>`;
  $('#impFile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const text = await extractPdfText(f);
    if (!text.trim()) return toast('Este PDF não tem texto extraível (provavelmente escaneado). Cole o texto manualmente.');
    $('#impText').value = text; $('#impParse').click();
  };
  $('#impParse').onclick = () => {
    const rows = parseImportText($('#impText').value);
    if (!rows.length) return toast('Não reconheci nenhuma linha de aluno. Confira o formato ou cole como tabela/texto rotulado.');
    const FIELDS = [['call_number','Nº'],['name','Aluno'],['enrollment','Matrícula'],['cpf','CPF aluno'],
      ['birth_date','Nascimento'],['guardian_name','Responsável'],['guardian_cpf','CPF resp.'],
      ['guardian_phone','Telefone'],['guardian_email','E-mail'],['address','Endereço'],['situation','Situação']];
    const enrollCount = {};
    rows.forEach(r => { if (r.enrollment) enrollCount[r.enrollment] = (enrollCount[r.enrollment] || 0) + 1; });
    const problems = r => {
      const bad = {}, warn = {};
      if (!r.name) bad.name = 'sem nome';
      if (!r.enrollment) bad.enrollment = 'sem matrícula';
      else if (enrollCount[r.enrollment] > 1) bad.enrollment = 'matrícula repetida';
      if (r.cpf && !cpfValido(r.cpf)) warn.cpf = 'CPF confira';
      if (r.guardian_cpf && !cpfValido(r.guardian_cpf)) warn.guardian_cpf = 'CPF confira';
      if (!r.guardian_cpf) warn.guardian_cpf = 'vazio';
      if (r.guardian_phone && impDigits(r.guardian_phone).length < 10) warn.guardian_phone = 'telefone curto';
      if (!r.guardian_phone) warn.guardian_phone = 'vazio';
      if (!r.guardian_name) warn.guardian_name = 'vazio';
      return { bad, warn, total: Object.keys(bad).length + Object.keys(warn).length };
    };
    const withProblems = rows.filter(r => problems(r).total > 0).length;
    const selectedClass = classById(ui.classId)?.name || '';
    const classWarn = rows.detectedClass && selectedClass &&
      rows.detectedClass.toUpperCase() !== selectedClass.toUpperCase()
      ? `<p class="imp-alert">⚠ O texto parece ser da <b>Turma ${esc(rows.detectedClass)}</b>, mas a turma selecionada é <b>${esc(selectedClass)}</b>. Não troquei nada sozinho — confira antes de salvar.</p>` : '';
    $('#impResult').innerHTML = `<h4>Confira antes de salvar</h4>
      <p><b>${rows.length} aluno(s) lidos</b> · ${rows.length - withProblems} completo(s) · ${withProblems} para conferir
      ${rows.detectedClass ? '· turma detectada no texto: <b>' + esc(rows.detectedClass) + '</b>' : ''}</p>
      ${classWarn}
      <p class="muted">Amarelo = vazio ou confira (ex.: CPF com dígito verificador inválido). Vermelho = problema (sem nome/matrícula ou matrícula repetida). Você pode corrigir qualquer campo aqui antes de salvar.
      <b>${rows.filter(r => cpfValido(r.guardian_cpf)).length} responsável(is) com CPF válido</b>: acesso ao portal dos pais <b>automático</b> ao salvar (login CPF + senha inicial 123456, sem autorização da coordenação).</p>
      <div class="imp-scroll"><table><tr>${FIELDS.map(([, l]) => `<th>${l}</th>`).join('')}</tr>
      ${rows.map((r, i) => { const pr = problems(r);
        return `<tr>${FIELDS.map(([f]) => `<td><input data-row="${i}" data-field="${f}" value="${esc(r[f] || '')}"
          class="${pr.bad[f] ? 'imp-bad' : pr.warn[f] ? 'imp-warn' : ''}"
          title="${esc(pr.bad[f] || pr.warn[f] || '')}" style="margin:0"></td>`).join('')}</tr>`; }).join('')}
      </table></div>
      <button id="impSave">Salvar alunos na turma ${esc(selectedClass)}</button>`;
    $('#impSave').onclick = async () => {
      document.querySelectorAll('[data-row]').forEach(inp => rows[+inp.dataset.row][inp.dataset.field] = inp.value.trim());
      const seen = new Set(), dups = [];
      rows.forEach(r => { if (r.enrollment && seen.has(r.enrollment)) dups.push(r.enrollment); seen.add(r.enrollment); });
      const semNome = rows.filter(r => !r.name || !r.enrollment).length;
      if ((dups.length || semNome) && !confirm(
        (dups.length ? 'Matrícula(s) repetida(s): ' + [...new Set(dups)].join(', ') + '. Salvar por cima atualiza o mesmo aluno, não duplica. ' : '') +
        (semNome ? semNome + ' linha(s) sem nome ou matrícula serão ignoradas. ' : '') + 'Salvar mesmo assim?')) return;
      try {
        let saved = 0;
        for (const r of rows) {
          if (!r.name || !r.enrollment) continue;
          const [stu] = await upsert('students', [{ name: r.name, enrollment: r.enrollment,
            guardian_name: r.guardian_name,
            guardian_cpf: cpfValido(r.guardian_cpf) ? digits(r.guardian_cpf) : '',
            guardian_phone: r.guardian_phone,
            guardian_email: r.guardian_email, birth_date: impDate(r.birth_date) || null,
            cpf: cpfValido(r.cpf) ? digits(r.cpf) : '', address: r.address || '' }], 'enrollment');
          await upsert('enrollments', [{ student_id: stu.id, class_id: ui.classId, year: ui.year,
            call_number: r.call_number ? +r.call_number : null, situation: impSituation(r.situation) || 'cursando' }], 'student_id,year');
          saved++;
        }
        await audit('Importou alunos', saved + ' alunos');
        await loadData(); renderSchool(); toast(saved + ' aluno(s) importados. Responsável com CPF válido já entra no portal com CPF + 123456.');
      } catch (e) { toast(e.message); }
    };
  };
}

/* ---------- Usuários e ajustes ---------- */
/* ---------- Portal dos pais (ADM/coordenação, somente leitura) ---------- */
function guardianKids(cpf) {
  const d = digits(cpf);
  return state.students.filter(st => digits(st.guardian_cpf) === d && d);
}
function accessLine(a) {
  const kids = guardianKids(a.guardian_cpf);
  const nome = kids[0]?.guardian_name || 'Responsável';
  const turmas = [...new Set(kids.map(k => studentClass(k.id).c?.name).filter(Boolean))].join(', ');
  return { nome, kids, turmas };
}
const GUARDIAN_TOPICS = {
  'Frequência': ['Faltas frequentes','Atrasos','Justificativa/atestado','Transporte','Saúde do aluno'],
  'Aprendizagem': ['Notas/recuperação','Tarefas e material','Provas','Reforço'],
  'Convivência': ['Comportamento','Celular em aula','Conflito com colegas','Notificação/Mediação/convocação'],
  'Combinados': ['Responsável ciente','Combinou acompanhar','Retornar em outra data','Encaminhar à rede de proteção'],
};
function viewPortalPais(el) {
  if (!isCadastroRole()) {
    el.innerHTML = '<div class="card">Esta área é só do ADM, da coordenação e da secretaria.</div>';
    return;
  }
  const yearClasses = sortClasses(state.classes.filter(c => c.year === ui.year));
  if (!yearClasses.some(c => c.id === ui.portalClassId)) ui.portalClassId = ui.classId || yearClasses[0]?.id || null;
  const students = ui.portalClassId ? classStudents(ui.portalClassId) : [];
  if (!students.some(st => st.id === ui.portalStudentId)) ui.portalStudentId = students[0]?.id || null;
  const sel = students.find(st => st.id === ui.portalStudentId) || null;
  const logReady = Array.isArray(state.accessLog);
  const log = logReady ? state.accessLog : [];

  // --- detalhe do aluno selecionado ---
  let detail = '';
  if (sel) {
    const abs = absencesOf(sel.id).sort((a, b) => b.date.localeCompare(a.date));
    const warns = state.warnings.filter(w => w.student_id === sel.id);
    const myClassIds = state.enrollments.filter(e => e.student_id === sel.id).map(e => e.class_id);
    const notices = state.notices.filter(n => n.scope === 'todos' ||
      (n.scope === 'aluno' && n.student_id === sel.id) ||
      (n.scope === 'turma' && myClassIds.includes(n.class_id)));
    const evOf = (type, id, date) => state.events.filter(e => e.student_id === sel.id && e.ref_type === type &&
      (id ? e.ref_id === id : e.ref_date === date));
    const justs = state.events.filter(e => e.student_id === sel.id && e.kind === 'justificativa')
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const myLog = log.filter(a => digits(a.guardian_cpf) === digits(sel.guardian_cpf) && digits(sel.guardian_cpf));
    detail = `
    <div class="card">
      <h3>${esc(sel.name)} — turma ${esc(classLabel(classById(ui.portalClassId)))} · nº ${sel.call_number ?? '—'}</h3>
      <p>Responsável: <b>${esc(sel.guardian_name || '—')}</b> · CPF ${maskCpf(sel.guardian_cpf)} ·
      Telefone ${esc(sel.guardian_phone || '—')}${sel.guardian_email ? ' · ' + esc(sel.guardian_email) : ''}</p>
      <p class="muted">Pré-visualização <b>somente leitura</b> do que o responsável vê deste aluno no portal dele.
      Nada aqui altera dados nem registra visualização em nome do pai.</p>
      <h4>Faltas (${abs.length})</h4>
      ${abs.map(a => { const st = guardianStatus(sel.id, 'falta', a.id, a.date);
        const just = evOf('falta', a.id, a.date).find(e => e.kind === 'justificativa');
        return `<p><b>${fmtDate(a.date)}</b> — turma ${esc(classLabel(classById(a.class_id)))}
          <span class="badge ${st.cls}">${esc(st.label)}</span>${just ? attachmentBtn(just) : ''}</p>`; }).join('') || '<p class="muted">Nenhuma falta. 🎉</p>'}
      <h4>Notificações / Mediações (${warns.length})</h4>
      ${warns.map(w => { const st = guardianStatus(sel.id, 'advertencia', w.id, w.date);
        return `<p><b>${fmtDate(w.date)}</b> <span class="badge ${w.severity}">${SEVERITY[w.severity]}</span>
          ${esc(w.occurrence)}<br><span class="muted">${esc(w.measure)}</span>
          <span class="badge ${st.cls}">${esc(st.label)}</span></p>`; }).join('') || '<p class="muted">Nenhuma notificação/mediação.</p>'}
      <h4>Informativos que ele recebe (${notices.length})</h4>
      ${notices.map(n => { const st = guardianStatus(sel.id, 'informativo', n.id, null);
        return `<p><b>${esc(n.title)}</b> <span class="muted">${fmtDate(n.created_at?.slice(0,10))}</span>
          <span class="badge ${st.cls}">${esc(st.label)}</span><br>${esc(n.body)}</p>`; }).join('') || '<p class="muted">Nenhum informativo.</p>'}
    </div>
    <div class="card">
      <h3>Justificativas e documentos do responsável (${justs.length})</h3>
      ${justs.length ? `<table><tr><th>Enviada em</th><th>Falta de</th><th>Motivo</th><th>Texto</th><th>Documento</th></tr>
        ${justs.map(j => `<tr><td>${fmtDateTime(j.created_at)}</td><td>${fmtDate(j.ref_date)}</td>
          <td>${esc(j.reason || '—')}</td><td>${esc(j.message || '—')}</td>
          <td>${j.attachment_path ? attachmentBtn(j) : '<span class="muted">sem anexo</span>'}</td></tr>`).join('')}
        </table>` : '<p class="muted">O responsável ainda não justificou nenhuma falta deste aluno.</p>'}
    </div>
    <div class="card">
      <h3>Acessos deste responsável</h3>
      ${!logReady ? '<p class="imp-alert">Registro de acessos ainda não ativado: rode a atualização do banco (SQL <b>atualizar-portal-pais-acessos.sql</b>) no Supabase.</p>'
        : myLog.length ? `<table><tr><th>Quando</th><th>Evento</th></tr>
          ${myLog.slice(0, 50).map(a => `<tr><td>${fmtDateTime(a.created_at)}</td>
            <td><span class="badge ${a.event === 'entrou' ? 'ok' : 'info'}">${a.event === 'entrou' ? '➡ Entrou' : '⬅ Saiu'}</span></td></tr>`).join('')}
          </table>`
        : '<p class="muted">Nenhum acesso registrado ainda (o registro começa depois da atualização do banco).</p>'}
      <p class="muted">“Saiu” só aparece quando o responsável clica em <b>Sair</b>. Fechar a aba/app não registra saída — a sessão fica conectada no aparelho.</p>
    </div>`;
  }

  // --- lista geral de acessos (filtrável) ---
  const q = ui.portalAccessSearch.trim().toLowerCase();
  let general = log;
  if (ui.portalAccessCpf) general = general.filter(a => digits(a.guardian_cpf) === ui.portalAccessCpf);
  if (q) general = general.filter(a => {
    const { nome, kids, turmas } = accessLine(a);
    return (nome + ' ' + kids.map(k => k.name).join(' ') + ' ' + turmas + ' ' + digits(a.guardian_cpf))
      .toLowerCase().includes(q);
  });

  // --- justificativas de falta ORGANIZADAS POR TURMA ---
  const allJusts = state.events.filter(e => e.kind === 'justificativa')
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const justClassOf = j => studentClass(j.student_id).c;
  const justGroups = yearClasses.map(c => ({ c,
    items: allJusts.filter(j => justClassOf(j)?.id === c.id) }))
    .filter(g => !ui.justClassFilter || String(g.c.id) === String(ui.justClassFilter));
  const justOrphans = allJusts.filter(j => !justClassOf(j));
  const justRow = j => { const st = studentById(j.student_id);
    const gst = guardianStatus(j.student_id, 'falta', j.ref_id, j.ref_date);
    return `<tr><td><a href="#" data-pp-just-student="${j.student_id}">${esc(st?.name || 'aluno')}</a></td>
      <td>${fmtDate(j.ref_date)}</td><td>${fmtDateTime(j.created_at)}</td>
      <td>${esc(j.reason || '—')}</td><td>${esc(j.message || '—')}</td>
      <td>${j.attachment_path ? attachmentBtn(j) : '<span class="muted">sem anexo</span>'}</td>
      <td><span class="badge ${gst.cls}">${esc(gst.label)}</span></td></tr>`; };
  const justCard = `
  <div class="card" id="justificativas-por-turma"><h3>📝 Justificativas de falta por turma (${allJusts.length})</h3>
    <div class="row"><label style="flex:2">Filtrar por turma
      <select id="ppJustClass"><option value="">Todas as turmas</option>
      ${yearClasses.map(c => { const n = allJusts.filter(j => justClassOf(j)?.id === c.id).length;
        return `<option value="${c.id}" ${String(ui.justClassFilter) === String(c.id) ? 'selected' : ''}>${esc(classLabel(c))} — ${n} justificativa(s)</option>`; }).join('')}
      </select></label></div>
    ${justGroups.map(g => `<details ${g.items.length ? 'open' : ''}>
      <summary><b>Turma ${esc(classLabel(g.c))}</b> <span class="muted">— ${g.items.length} justificativa(s)</span></summary>
      ${g.items.length ? `<div class="imp-scroll"><table><tr><th>Aluno</th><th>Falta de</th><th>Enviada em</th><th>Motivo</th><th>Texto</th><th>Atestado/documento</th><th>Status</th></tr>
        ${g.items.map(justRow).join('')}</table></div>`
        : '<p class="muted">Nenhuma justificativa nesta turma.</p>'}
      </details>`).join('')}
    ${!ui.justClassFilter && justOrphans.length ? `<details open><summary><b>Sem turma no ano</b> <span class="muted">— ${justOrphans.length}</span></summary>
      <div class="imp-scroll"><table><tr><th>Aluno</th><th>Falta de</th><th>Enviada em</th><th>Motivo</th><th>Texto</th><th>Atestado/documento</th><th>Status</th></tr>
      ${justOrphans.map(justRow).join('')}</table></div></details>` : ''}
    ${allJusts.length ? '' : '<p class="muted">Nenhuma justificativa de falta enviada pelos responsáveis ainda.</p>'}
  </div>`;

  // Atendimento ao responsável: chamado x compareceu (quantitativo)
  const visits = Array.isArray(state.guardianVisits) ? state.guardianVisits : null;
  const visitsOf = sid => (visits || []).filter(v => v.student_id === sid);
  const calledN = (visits || []).filter(v => v.status === 'chamado').length;
  const cameN = (visits || []).filter(v => v.status === 'compareceu').length;
  const portalClasses = sortClasses(yearClasses.filter(c =>
    classInUnit(c) && !isSpecial(c) && inGlobalShift(c)));
  if (portalClasses.length && !portalClasses.some(c => c.id === ui.portalClassId))
    ui.portalClassId = portalClasses[0].id;
  const pq = (ui.portalSearch || '').trim().toLowerCase();
  const portalStudents = (ui.portalClassId ? classStudents(ui.portalClassId) : students)
    .filter(st => !pq || st.name.toLowerCase().includes(pq) ||
      String(st.guardian_name || '').toLowerCase().includes(pq));
  const selVisits = sel ? visitsOf(sel.id) : [];
  const selConvs = sel ? [
    ...state.events.filter(e => e.student_id === sel.id).map(e => ({
      at: e.created_at, who: 'Responsável',
      text: ({ justificativa: 'Justificativa', ciente: 'Ciente',
        visualizou: 'Visualizou' }[e.kind] || e.kind) +
        (e.reason ? ' · ' + e.reason : '') + (e.message ? ' · ' + e.message : '') })),
    ...selVisits.map(v => ({ at: v.created_at,
      who: v.recorded_by_name || 'Escola',
      text: (v.status === 'compareceu'
        ? '🤝 Responsável compareceu à escola' : '📣 Responsável chamado') +
        (v.note ? ' · ' + v.note : '') })),
    ...state.warnings.filter(w => w.student_id === sel.id).map(w => ({
      at: w.created_at, who: w.created_by || 'Escola',
      text: 'Notificação/Mediação: ' + w.occurrence +
        (w.summon_guardian ? ' · 📣 CONVOCAÇÃO do responsável' : '') })),
    ...(Array.isArray(state.guardianConversations) ? state.guardianConversations : [])
      .filter(c => c.student_id === sel.id).map(c => ({
        at: c.created_at, who: c.author_name || 'Escola',
        text: '💬 Conversa com o responsável' +
          (c.topics ? ' · ' + c.topics : '') +
          (c.detail ? ' · ' + c.detail : '') })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at))) : [];
  const atendimentoCard = `<div class="card" id="atendimento-responsavel">
    <h3>🤝 Atendimento ao responsável — chamado × compareceu</h3>
    ${visits === null
      ? '<p class="imp-alert"><b>Falta ativar no banco:</b> rode o SQL <b>atualizar-2026-12-27c.sql</b> (ou o CORRIGIR-portal-pais.sql) no Supabase → Correr.</p>'
      : `<div class="grid">
          <div class="card"><div class="stat">${calledN}</div>📣 Responsáveis chamados</div>
          <div class="card"><div class="stat">${cameN}</div>🤝 Compareceram à escola</div>
        </div>`}
    <div class="row">
      <label>🌗 Turno <select id="ppShift">
        <option value="">Todos os turnos (gestão)</option>
        ${['Matutino','Vespertino','Noturno','Integral'].map(x =>
          `<option value="${x}" ${ui.shiftFilter === x ? 'selected' : ''}>${x}</option>`).join('')}
      </select></label>
      <div style="flex:2">${classPickerHtml(portalClasses, ui.portalClassId, 'data-pp-class')}</div>
      <label style="flex:2">Buscar aluno ou responsável
        <input id="ppStudentSearch" value="${esc(ui.portalSearch || '')}" placeholder="Digite o nome…"></label>
    </div>
    <table><tr><th>Nº</th><th>Aluno</th><th>Responsável</th><th>Chamado</th><th>Compareceu</th><th></th></tr>
    ${portalStudents.map(st => { const vs = visitsOf(st.id); return `<tr class="${st.id === ui.portalStudentId ? 'sel-row' : ''}">
      <td>${st.call_number ?? ''}</td><td><b>${esc(st.name)}</b></td>
      <td>${esc(st.guardian_name || '—')}<br><span class="muted">${esc(st.guardian_phone || '')}</span></td>
      <td>${vs.filter(v => v.status === 'chamado').length}</td>
      <td>${vs.filter(v => v.status === 'compareceu').length}</td>
      <td><button class="${st.id === ui.portalStudentId ? '' : 'secondary'}" data-pp-student="${st.id}">Conversas / registrar</button></td></tr>`; }).join('')
      || '<tr><td colspan="6">Nenhum aluno nesta turma/busca.</td></tr>'}
    </table>
    ${sel ? `<h4>${esc(sel.name)} — responsável ${esc(sel.guardian_name || '—')}</h4>
    <p>Chamado <b>${selVisits.filter(v => v.status === 'chamado').length}</b> vez(es) ·
       compareceu <b>${selVisits.filter(v => v.status === 'compareceu').length}</b> vez(es).</p>
    <h4>💬 Registrar conversa com o responsável</h4>
    <p class="muted">Semelhante ao registro do professor, direcionado ao responsável:
    clique nos tópicos da conversa, escreva o detalhe e salve. Fica no histórico abaixo
    e o responsável vê no portal dele.</p>
    ${Object.entries(GUARDIAN_TOPICS).map(([cat, items]) =>
      `<p class="occ-cat">${esc(cat)}</p><div class="chips">${items.map(i =>
        `<button type="button" class="chip ${(ui.guardianTopics || []).includes(i) ? 'on' : ''}" data-gtopic="${esc(i)}">${esc(i)}</button>`).join('')}</div>`).join('')}
    <label>Detalhe da conversa (o que foi combinado)
      <textarea id="gconvDetail" rows="2" placeholder="Ex.: responsável explicou o transporte e combinou justificar pelo portal"></textarea></label>
    <div class="row">
      <button id="gconvSave">💬 Salvar conversa</button>
      <input id="visitNote" placeholder="Observação do atendimento (opcional)" style="flex:2">
      <button id="visitCame">🤝 Responsável compareceu</button>
      <button class="secondary" id="visitCalled">📣 Registrar chamado</button>
    </div>
    ${Array.isArray(state.guardianConversations) ? '' :
      '<p class="imp-alert"><b>Falta ativar no banco:</b> rode o SQL <b>atualizar-2026-12-27d.sql</b> (ou o CORRIGIR-portal-pais.sql) para salvar conversas.</p>'}
    <h4>Conversas e registros sobre o aluno (${selConvs.length})</h4>
    ${selConvs.map(c => `<p class="rede-update"><span class="muted">${fmtDateTime(c.at)}</span>
      <b>${esc(c.who)}</b> — ${esc(c.text)}</p>`).join('')
      || '<p class="muted">Nenhum registro ainda.</p>'}` : ''}
  </div>`;
  el.innerHTML = `
  ${atendimentoCard}
  ${justCard}
  <div class="card"><h3>Portal dos responsáveis — ver como o responsável</h3><p class="muted"><b>${BRAND_FULL}</b></p>
    <table><tr><th>Nº</th><th>Aluno</th><th>Responsável</th><th>Retorno do pai</th><th></th></tr>
    ${students.map(st => {
      const justN = state.events.filter(e => e.student_id === st.id && e.kind === 'justificativa').length;
      const docN = state.events.filter(e => e.student_id === st.id && e.kind === 'justificativa' && e.attachment_path).length;
      return `<tr class="${st.id === ui.portalStudentId ? 'sel-row' : ''}"><td>${st.call_number ?? ''}</td>
        <td><b>${esc(st.name)}</b></td><td>${esc(st.guardian_name || '—')}<br><span class="muted">${esc(st.guardian_phone || '')}</span></td>
        <td>${justN} justificativa(s)${docN ? ' · 📎 ' + docN + ' documento(s)' : ''}</td>
        <td><button class="${st.id === ui.portalStudentId ? '' : 'secondary'}" data-pp-student="${st.id}">Ver portal</button></td></tr>`;
    }).join('') || '<tr><td colspan="5">Sem alunos nesta turma.</td></tr>'}
    </table>
  </div>
  ${detail}
  <div class="card"><h3>Acessos recentes dos responsáveis — quem entra, quem sai</h3>
    ${!logReady ? '<p class="imp-alert">Registro de acessos ainda não ativado: rode a atualização do banco (SQL <b>atualizar-portal-pais-acessos.sql</b>) no Supabase e atualize a página.</p>' : `
    <div class="row">
      <label style="flex:2">Buscar por responsável, aluno, turma ou CPF
        <input id="ppSearch" value="${esc(ui.portalAccessSearch)}" placeholder="Ex.: Mariana, 9A, Ana Clara…"></label>
      ${ui.portalAccessCpf ? '<button class="secondary" id="ppClearFilter">Limpar filtro deste responsável</button>' : ''}
    </div>
    <table><tr><th>Quando</th><th>Responsável</th><th>Aluno(s) / turma(s)</th><th>Evento</th><th></th></tr>
    ${general.slice(0, 100).map(a => { const { nome, kids, turmas } = accessLine(a);
      return `<tr><td>${fmtDateTime(a.created_at)}</td>
        <td><b>${esc(nome)}</b><br><span class="muted">CPF ${maskCpf(a.guardian_cpf)}</span></td>
        <td>${kids.map(k => esc(k.name)).join(', ') || '—'}${turmas ? ' · ' + esc(turmas) : ''}</td>
        <td><span class="badge ${a.event === 'entrou' ? 'ok' : 'info'}">${a.event === 'entrou' ? '➡ Entrou' : '⬅ Saiu'}</span></td>
        <td>${kids[0] ? `<button class="secondary" data-pp-access="${digits(a.guardian_cpf)}" data-pp-kid="${kids[0].id}">Filtrar</button>` : ''}</td></tr>`;
    }).join('') || '<tr><td colspan="5">Nenhum acesso registrado neste filtro.</td></tr>'}
    </table>
    <p class="muted">Mostrando até 100 acessos mais recentes. “Saiu” só quando o responsável clica em Sair; fechar a aba não registra.</p>`}
  </div>`;

  bindClassPicker(el, 'data-pp-class', v => {
    if (v) { ui.portalClassId = +v; ui.portalStudentId = null; renderSchool(); } });
  const ppShift = $('#ppShift');
  if (ppShift) ppShift.onchange = e => { setGlobalShift(e.target.value);
    ui.portalClassId = null; renderSchool(); };
  const ppSS = $('#ppStudentSearch');
  if (ppSS) ppSS.onchange = e => { ui.portalSearch = e.target.value; renderSchool(); };
  const saveVisit = async status => {
    if (!sel) return toast('Selecione um aluno.');
    try {
      await insert('guardian_visits', [{ student_id: sel.id,
        class_id: ui.portalClassId, guardian_name: sel.guardian_name || '',
        status, date: ui.date, note: $('#visitNote')?.value.trim() || '',
        recorded_by: profile.id,
        recorded_by_name: profile.name || profile.email }]);
      await audit(status === 'compareceu' ? 'Responsável compareceu' : 'Responsável chamado',
        sel.name);
      await loadData(); renderSchool();
      toast(status === 'compareceu'
        ? 'Presença do responsável registrada. 🤝' : 'Chamado registrado. 📣');
    } catch (e) { toast('Não salvou: rode o SQL atualizar-2026-12-27c.sql. (' + e.message + ')'); }
  };
  el.querySelectorAll('[data-gtopic]').forEach(b => b.onclick = () => {
    const t = b.dataset.gtopic;
    ui.guardianTopics = (ui.guardianTopics || []).includes(t)
      ? ui.guardianTopics.filter(x => x !== t) : [...(ui.guardianTopics || []), t];
    b.classList.toggle('on');
  });
  const gSave = $('#gconvSave');
  if (gSave) gSave.onclick = async () => {
    if (!sel) return toast('Selecione um aluno.');
    const topics = (ui.guardianTopics || []).join('; ');
    const detail = $('#gconvDetail')?.value.trim() || '';
    if (!topics && !detail) return toast('Clique em um tópico ou escreva o detalhe da conversa.');
    try {
      await insert('guardian_conversations', [{ student_id: sel.id,
        class_id: ui.portalClassId, guardian_name: sel.guardian_name || '',
        kind: 'conversa', topics, detail, date: ui.date,
        author_id: profile.id, author_name: profile.name || profile.email }]);
      ui.guardianTopics = [];
      await audit('Conversa com responsável', sel.name + ': ' + (topics || detail));
      await loadData(); renderSchool();
      toast('Conversa registrada. 💬 O responsável vê no portal dele.');
    } catch (e) { toast('Não salvou: rode o SQL atualizar-2026-12-27d.sql. (' + dbErrorPT(e) + ')'); }
  };
  const vCame = $('#visitCame'); if (vCame) vCame.onclick = () => saveVisit('compareceu');
  const vCalled = $('#visitCalled'); if (vCalled) vCalled.onclick = () => saveVisit('chamado');
  const ppJust = $('#ppJustClass');
  if (ppJust) ppJust.onchange = e => { ui.justClassFilter = e.target.value; renderSchool();
    document.querySelector('#justificativas-por-turma')?.scrollIntoView({ behavior: 'smooth' }); };
  el.querySelectorAll('[data-pp-just-student]').forEach(a => a.onclick = e => {
    e.preventDefault(); const kid = studentById(+a.dataset.ppJustStudent);
    const sc = kid ? studentClass(kid.id) : null;
    if (sc?.c) { ui.portalClassId = sc.c.id; ui.portalStudentId = kid.id; }
    renderSchool();
  });
  el.querySelectorAll('[data-pp-student]').forEach(b => b.onclick = () => {
    ui.portalStudentId = +b.dataset.ppStudent; renderSchool();
  });
  const search = $('#ppSearch');
  if (search) search.onchange = e => { ui.portalAccessSearch = e.target.value; renderSchool(); };
  const clear = $('#ppClearFilter');
  if (clear) clear.onclick = () => { ui.portalAccessCpf = ''; renderSchool(); };
  el.querySelectorAll('[data-pp-access]').forEach(b => b.onclick = () => {
    ui.portalAccessCpf = b.dataset.ppAccess;
    const kid = studentById(+b.dataset.ppKid);
    const sc = kid ? studentClass(kid.id) : null;
    if (sc?.c) { ui.portalClassId = sc.c.id; ui.portalStudentId = kid.id; }
    renderSchool();
  });
  bindAtestadoButtons(el);
}

async function viewUsuarios(el) {
  if (!isAdmRole()) {
    el.innerHTML = `<div class="card"><h3>Meu acesso</h3><p>${esc(profile.name)} (${esc(profile.email)}) — ${roleLabel(profile.role)}.
    Turmas liberadas aparecem no seletor de turma. Suas observações orais são só suas (a coordenação vê todas).</p></div>`;
    return;
  }
  el.innerHTML = '<div class="card">Carregando usuários…</div>';
  let profiles = [], teacherClasses = [], auditRows = [], invites = [], allRoles = [];
  try {
    [profiles, teacherClasses, auditRows, invites, allRoles] = await Promise.all([
      rest('profiles', '?select=*&order=created_at'),
      rest('teacher_classes', '?select=*'),
      rest('audit_log', '?select=*&order=created_at.desc&limit=50'),
      rest('invited_users', '?select=*&order=created_at.desc').catch(() => []),
      rest('user_roles', '?select=*').catch(() => null)]);
  } catch (e) { el.innerHTML = '<div class="card">' + esc(e.message) + '</div>'; return; }
  const yearClasses = sortClasses(state.classes.filter(c => c.year === ui.year && classInUnit(c)));
  const units = Array.isArray(state.units) ? state.units : null;
  const className = id => classLabel(classById(id)) || ('#' + id);
  el.innerHTML = `
  <div class="card"><h3>👥 Usuários e ajustes</h3><div class="row">
    <button class="secondary" data-usr-go="#usr-ativos">👥 Ativos e acessos</button>
    <button class="secondary" data-usr-go="#usr-convite">🎉 Convidar</button>
    <button class="secondary" data-usr-go="#usr-unidades">🏫 Unidades</button>
    <button class="secondary" data-usr-go="#usr-ajustes">⚙️ Ajustes</button>
    <button class="secondary" data-usr-go="#usr-lgpd">🔒 LGPD</button>
    <button class="secondary" data-usr-go="#usr-historico">🕘 Histórico</button></div>
    <p class="muted">As mesmas seções estão no menu ☰.</p></div>
  <div class="card" id="usr-ajustes"><h3>⚙️ Ajustes da escola</h3>
    <label>Nome da escola</label><input id="setName" value="${esc(state.settings.school_name || '')}">
    <label>Telefone da escola</label><input id="setPhone" value="${esc(state.settings.school_phone || '')}">
    <button id="setSave">Salvar ajustes</button>
    <button id="promote" class="secondary">Virar o ano: criar turmas de ${ui.year + 1} e promover alunos</button>
  </div>
  <div class="card" id="usr-unidades"><h3>🏫 Unidades da escola</h3>
    ${units === null
      ? '<p class="imp-alert"><b>Falta ativar no banco:</b> rode o SQL <b>atualizar-unidades-senha.sql</b> (ou o CORRIGIR-portal-pais.sql) no Supabase para ter várias unidades.</p>'
      : `<p class="muted">Você troca de unidade no seletor <b>Unidade</b> no topo (ou vê Todas) e cria/edita/desativa unidades — coordenação e ADM. Turmas, chamada, painel e relatórios mostram só a unidade escolhida.</p>
    ${units.map(u => `<p><b>${esc(u.name)}</b> ${u.active === false ? '<span class="badge vermelha">inativa</span>' : ''}
      <span class="muted">· ${state.classes.filter(c => c.unit_id === u.id).length} turma(s)</span>
      ${isAdmRole() ? `<button class="secondary" data-unit-edit="${u.id}">✏️ Editar</button>
      <button class="secondary" data-unit-toggle="${u.id}">${u.active === false ? 'Reativar' : 'Desativar'}</button>` : ''}</p>`).join('') || '<p class="muted">Nenhuma unidade ainda.</p>'}
    ${isAdmRole() ? `<div class="row"><label>Nome da nova unidade <input id="unitName" placeholder="Ex.: Unidade Centro / Anexo"></label>
    <button id="unitSave">+ Criar unidade</button></div>` : ''}`}
  </div>
  <div class="card" id="usr-convite"><h3>🎉 Convidar usuário</h3>
    <p class="muted">${isSuperAdm()
      ? 'O ADM pode convidar professor, coordenação, secretaria, Proteção Social ou outro ADM.'
      : 'A coordenação pode convidar professor, coordenação, secretaria e Proteção Social (Conselho Tutelar/rede). Só não convida outro ADM — isso é só com o ADM.'}
    A <b>Proteção Social</b> entra pelo portal próprio e vê <b>somente os casos encaminhados</b> — sem turmas liberadas.
    A <b>secretaria</b> cuida de cadastro/importação/contatos/atestados e do acompanhamento do Conselho/Rede (sem aprovar recado nem excluir relatório).
    Ao salvar, a plataforma <b>gera um código de acesso</b> (ex.: K7P-2QX) e monta a
    <b>mensagem de boas-vindas pronta</b> para copiar e mandar no WhatsApp — <b>sem confirmação por e-mail</b>.
    A pessoa digita e-mail, cria a senha dela e digita o código: já cai com o papel,
    a unidade e as turmas marcados aqui — sem precisar liberar depois.
    <b>Sim, um e-mail pode ter vários cargos:</b> marque o cargo principal + turno e, se quiser,
    um <b>segundo cargo</b> em outro turno (ex.: professor de manhã, coordenação à tarde).
    A pessoa troca de cargo no topo do app, em <b>🔄 Meu cargo</b>.</p>
    <div class="row">
      <label>Nome <input id="invName" placeholder="Nome completo"></label>
      <label>Disciplina <input id="invSubject" placeholder="Ex.: Matemática"></label>
      <label>E-mail <input id="invEmail" type="email" placeholder="professor@escola.com"></label>
      <label>Função <select id="invRole">
        <option value="professor">Professor(a)</option>
        <option value="protecao">🛡 Proteção Social (Conselho/rede)</option>
        <option value="secretaria">🗂 Secretaria (cadastro/Conselho)</option>
        <option value="coordenacao">Coordenação</option><option value="gestor">Gestor(a)</option><option value="coordenador_turno">Coordenador(a) de turno</option>
        ${isSuperAdm() ? '<option value="adm">ADM</option>' : ''}
      </select></label>
      ${units ? `<label>Unidade <select id="invUnit">${unitOptions(effectiveUnitId() || profile.unit_id, '')}</select></label>` : ''}
      <label>Turno do cargo <select id="invShift">
        <option value="">Qualquer turno</option>
        ${['Matutino','Vespertino','Noturno'].map(x => `<option value="${x}">${x}</option>`).join('')}
      </select></label>
      <label>Segundo cargo (opcional) <select id="invRole2">
        <option value="">— nenhum —</option>
        <option value="professor">Professor(a)</option>
        <option value="secretaria">🗂 Secretaria</option>
        <option value="coordenacao">Coordenação</option><option value="gestor">Gestor(a)</option><option value="coordenador_turno">Coordenador(a) de turno</option>
        <option value="protecao">🛡 Proteção Social</option>
        ${isSuperAdm() ? '<option value="adm">ADM</option>' : ''}
      </select></label>
      <label>Turno do 2º cargo <select id="invShift2">
        <option value="">Qualquer turno</option>
        ${['Matutino','Vespertino','Noturno'].map(x => `<option value="${x}">${x}</option>`).join('')}
      </select></label>
    </div>
    <div id="invClasses"><label>Turmas liberadas</label>
    <label class="checkline"><input type="checkbox" id="invAllClasses">
      Liberar <b>todas as turmas</b> para esta pessoa</label>
    <div>${yearClasses.map(c => `<label class="checkline"><input type="checkbox" data-inv-class="${c.id}"> Turma ${esc(classLabel(c))}</label>`).join('') || '<span class="muted">Nenhuma turma neste ano.</span>'}</div></div>
    ${permissionsHtml('inv', { role: 'professor' })}
    <p class="muted">🔒 ${esc(LGPD_TEXT)} O texto vai na mensagem de boas-vindas e a ciência é registrada no primeiro acesso.</p>
    <button id="invSave">🎉 Salvar, gerar código e montar boas-vindas</button>
    <h4>Convites pendentes (${invites.length})</h4>
    ${invites.map(i => `<p><b>${esc(i.name || '(sem nome)')}</b> — ${esc(i.email)} · ${roleLabel(i.role)}${i.subject ? ' · ' + esc(i.subject) : ''}
      ${(i.class_ids || []).length ? '· turmas ' + i.class_ids.map(className).join(', ') : '· sem turmas'}
      ${unitById(i.unit_id) ? '· 🏫 ' + esc(unitById(i.unit_id).name) : ''}
      ${i.role2 ? ' + ' + roleLabel(i.role2) + (i.shift2 ? ' · ' + esc(i.shift2) : '') : ''}
      <br>${i.access_code
        ? `🎟️ Código: <b style="letter-spacing:.12em">${esc(i.access_code)}</b>
           <span class="muted">(vale até ${i.access_code_expires_at ? fmtDate(i.access_code_expires_at.slice(0,10)) : '—'}, uso único)</span>`
        : '<span class="imp-alert">Sem código ainda: rode o SQL atualizar-2026-12-27e.sql ou gere um código novo.</span>'}
      <button class="secondary" data-inv-copy="${i.id}">📋 Copiar boas-vindas (com código)</button>
      <button class="secondary" data-inv-regen="${i.id}">🔄 Gerar código novo</button>
      <button class="secondary" data-inv-del="${i.id}">Excluir convite</button>
      <details><summary>🔐 Permissões deste convite</summary>
        ${permissionsHtml('invid-' + i.id, i)}
        <button class="secondary" data-inv-perm-save="${i.id}">💾 Salvar permissões do convite</button>
      </details></p>`).join('') || '<p class="muted">Nenhum convite pendente.</p>'}
  </div>
  <div class="card" id="usr-ativos"><h3>👥 Usuários ativos — acesso e permissões</h3><p class="imp-alert"><b>Para mudar acesso de quem já está ativo:</b> abra a pessoa abaixo em <b>🔐 Acesso e permissões desta pessoa</b>, marque/desmarque os módulos e toque em <b>Salvar permissões</b>. Papel, cargos, turmas e senha ficam no mesmo cartão.</p>
    <p class="muted">Quem já entrou aparece aqui. A coordenação faz (quase) tudo: muda papel, unidade e turmas de qualquer usuário — só não exclui, desativa, rebaixa ou altera o ADM, nem promove alguém a ADM. Isso é só com o ADM.</p>
    ${profiles.map(p => `<div class="card"><b>${esc(p.name || '(sem nome)')}</b> — ${esc(p.email)}
      ${p.active === false ? '<span class="badge vermelha">desativado</span>' : ''}
      ${(isSuperAdm() || p.role !== 'adm') ? `<div class="row">
        <label>Nome <input data-pname="${p.id}" value="${esc(p.name || '')}"></label>
        <label>Disciplina <input data-psubject="${p.id}" value="${esc(p.subject || '')}"></label>
        <button class="secondary" data-profile-save="${p.id}">💾 Salvar nome/disciplina</button>
      </div>
      <p><b>Cargos deste e-mail:</b>
      ${allRoles === null ? '<span class="muted">rode o SQL atualizar-2026-12-27d.sql para multi-papel</span>'
        : (allRoles.filter(r => r.profile_id === p.id).map(r =>
            `<span class="badge info">${esc(roleLabel(r.role))}${r.shift ? ' · ' + esc(r.shift) : ''}</span>
             <button class="secondary" data-role-del="${p.id}|${esc(r.role)}|${esc(r.shift || '')}">✕</button>`).join(' ')
           || '<span class="muted">só o cargo principal</span>')}
      </p>
      <div class="row">
        <label>Adicionar cargo <select data-role-add-sel="${p.id}">
          <option value="professor">Professor(a)</option>
          <option value="secretaria">🗂 Secretaria</option>
          <option value="coordenacao">Coordenação</option><option value="gestor">Gestor(a)</option><option value="coordenador_turno">Coordenador(a) de turno</option>
          <option value="protecao">🛡 Proteção Social</option>
          ${isSuperAdm() ? '<option value="adm">ADM</option>' : ''}
        </select></label>
        <label>Turno <select data-role-add-shift="${p.id}">
          <option value="">Qualquer turno</option>
          ${['Matutino','Vespertino','Noturno'].map(x => `<option value="${x}">${x}</option>`).join('')}
        </select></label>
        <button class="secondary" data-role-add="${p.id}">➕ Adicionar cargo</button>
      </div>
      <div class="row">
        <button class="secondary" data-profile-toggle="${p.id}">${p.active === false ? '✅ Reativar conta' : '⏸ Desativar conta'}</button>
        ${p.id !== profile.id ? `<button class="danger" data-profile-del="${p.id}">🗑 Remover conta</button>` : ''}
      </div>` : ''}
      ${(isSuperAdm() || p.role !== 'adm')
        ? `<label>Papel <select data-role="${p.id}" ${p.id === profile.id && !isSuperAdm() ? 'disabled title="Você não muda o próprio papel"' : ''}>
            <option value="professor" ${p.role === 'professor' ? 'selected' : ''}>Professor(a)</option>
            <option value="protecao" ${p.role === 'protecao' ? 'selected' : ''}>🛡 Proteção Social</option>
            <option value="secretaria" ${p.role === 'secretaria' ? 'selected' : ''}>🗂 Secretaria</option>
            <option value="coordenacao" ${p.role === 'coordenacao' ? 'selected' : ''}>Coordenação</option><option value="gestor" ${p.role === 'gestor' ? 'selected' : ''}>Gestor(a)</option><option value="coordenador_turno" ${p.role === 'coordenador_turno' ? 'selected' : ''}>Coordenador(a) de turno</option>
            ${isSuperAdm() ? `<option value="adm" ${p.role === 'adm' ? 'selected' : ''}>ADM</option>` : ''}</select></label>`
        : `<span class="badge info">ADM 🔒 só o ADM altera</span>`}
      ${units ? ((isSuperAdm() || p.role !== 'adm')
        ? `<label>Unidade <select data-profile-unit="${p.id}">${unitOptions(p.unit_id, 'Sem unidade')}</select></label>`
        : `<span class="badge info">🏫 ${esc(unitById(p.unit_id)?.name || 'Unidade principal')}</span>`) : ''}
      ${(isSuperAdm() || p.role !== 'adm') ? `<div class="row">
        <button class="secondary" data-reset-pass="${p.id}">🔑 Gerar código para redefinir senha</button>
      </div>` : '<p class="muted">🔒 Senha do ADM: só o próprio ADM redefine.</p>'}
      <p class="muted">Redefinir <b>sem e-mail</b>: gera um código novo e monta a mensagem pronta para mandar.
      A pessoa digita e-mail, cria a senha nova e digita o código — a senha troca na hora.
      Nenhuma senha fica gravada no banco.
      ${p.must_change_password ? '<b>⏳ Troca de senha pendente.</b>' : ''}</p>
      ${(isSuperAdm() || p.role !== 'adm')
        ? `<details open><summary><b>🔐 Acesso e permissões desta pessoa</b> (liberar/bloquear módulos)</summary>
             ${permissionsHtml('p-' + p.id, p)}
             <button class="secondary" data-perm-save="${p.id}">💾 Salvar permissões</button>
           </details>` : ''}
      ${(isSuperAdm() || p.role !== 'adm') && p.role === 'professor'
        ? `<label class="checkline"><input type="checkbox" data-all-classes="${p.id}"
            ${p.all_classes ? 'checked' : ''}> Liberar <b>todas as turmas</b></label>` : ''}
      ${(isSuperAdm() || p.role !== 'adm')
        ? `<div>${yearClasses.map(c => `<label class="checkline"><input type="checkbox" data-tc="${p.id}:${c.id}"
            ${teacherClasses.some(t => t.profile_id === p.id && t.class_id === c.id) ? 'checked' : ''}> Turma ${esc(classLabel(c))}</label>`).join('')}</div>`
        : p.role === 'protecao'
          ? '<p class="muted">🛡 Portal da Proteção Social: só os casos encaminhados, sem turmas.</p>'
          : '<p class="muted">Acesso amplo (todas as turmas).</p>'}
    </div>`).join('') || '<p class="muted">Nenhum perfil ainda.</p>'}
  </div>
  <div class="card" id="usr-senha"><h3>🔑 Redefinir senha de responsável</h3>
    <label>CPF do responsável</label><input id="resetCpf" placeholder="000.000.000-00">
    <button id="resetGo" class="danger">Apagar senha (ele refaz o primeiro acesso)</button>
  </div>
  <div class="card" id="usr-lgpd"><h3>🔒 Acessos e ciência LGPD</h3>
    ${!Array.isArray(state.accessLogSchool)
      ? '<p class="imp-alert"><b>Falta ativar no banco:</b> rode o SQL <b>atualizar-fluxo-secretaria-lgpd.sql</b> (ou o CORRIGIR-portal-pais.sql) no Supabase para registrar acessos e ciência LGPD.</p>'
      : `<p class="muted">${(state.lgpdAcks || []).length} ciência(s) LGPD registrada(s) (texto ${LGPD_VERSION}) ·
        ${state.accessLogSchool.length} acesso(s) registrado(s). Só coordenação/ADM vê esta lista.</p>
        ${(state.accessLogSchool || []).slice(0, 30).map(a => `<p><span class="muted">${fmtDateTime(a.created_at)}</span>
          <b>${esc(a.name || a.email)}</b> — ${roleLabel(a.role)} ·
          ${a.event === 'lgpd_ciencia' ? '🔒 ciência LGPD (' + esc(a.text_version) + ')' : 'entrou no sistema'}</p>`).join('')
          || '<p class="muted">Nenhum acesso registrado ainda.</p>'}`}
  </div>
  <div class="card" id="usr-historico"><h3>🕘 Histórico de alterações</h3>
    ${auditRows.map(a => `<p><span class="muted">${esc(a.created_at?.slice(0,16).replace('T',' '))}</span>
      <b>${esc(a.actor)}</b> — ${esc(a.action)} ${esc(a.details)}</p>`).join('') || '<p class="muted">Vazio.</p>'}
  </div>`;
  el.querySelectorAll('[data-usr-go]').forEach(b => b.onclick = () =>
    document.querySelector(b.dataset.usrGo)?.scrollIntoView({ behavior: 'smooth' }));
  $('#setSave').onclick = async () => {
    await upsert('settings', [{ key: 'school_name', value: $('#setName').value },
      { key: 'school_phone', value: $('#setPhone').value }], 'key');
    await loadData(); renderSchool(); toast('Ajustes salvos.');
  };
  $('#promote').onclick = async () => {
    if (!confirm('Criar as turmas de ' + (ui.year + 1) + ' com os mesmos nomes e promover os alunos?')) return;
    try {
      for (const c of yearClasses) {
        const row = { year: ui.year + 1, name: c.name, grade: c.grade, shift: c.shift, ...(c.unit_id ? { unit_id: c.unit_id } : {}) };
        if (isSpecial(c)) row.kind = 'especial';
        const [nc] = await upsert('classes', [row], 'year,name');
        if (isSpecial(c)) {
          // Especial: copia os membros para a especial do ano novo,
          // sem mexer na matrícula regular de ninguém.
          const members = (state.specialStudents || []).filter(sc => sc.class_id === c.id);
          if (members.length) await upsert('special_class_students',
            members.map(sc => ({ class_id: nc.id, student_id: sc.student_id,
              added_by: profile.name || profile.email })), 'class_id,student_id');
        } else {
          for (const s of classStudents(c.id)) {
            await upsert('enrollments', [{ student_id: s.id, class_id: nc.id, year: ui.year + 1, call_number: s.call_number }], 'student_id,year');
          }
        }
      }
      await audit('Virou o ano', String(ui.year + 1));
      ui.year += 1; await loadData(); renderSchool(); toast('Ano virado. Ajuste turmas/números conforme a escola.');
    } catch (e) { toast(e.message); }
  };
  const unitSave = $('#unitSave');
  if (unitSave) unitSave.onclick = async () => {
    const name = $('#unitName').value.trim();
    if (!name) return toast('Digite o nome da unidade.');
    try {
      await insert('units', [{ name }]);
      await audit('Criou unidade', name);
      await loadData(); renderSchool(); toast('Unidade criada. Troque no seletor Unidade, no topo.');
    } catch (e) { toast('Não criou: ' + e.message); }
  };
  el.querySelectorAll('[data-unit-edit]').forEach(b => b.onclick = async () => {
    const u = unitById(+b.dataset.unitEdit);
    const name = prompt('Nome da unidade:', u?.name || '');
    if (!name?.trim()) return;
    try { await patch('units', '?id=eq.' + u.id, { name: name.trim() });
      await loadData(); renderSchool(); toast('Unidade renomeada.'); }
    catch (e) { toast(e.message); }
  });
  el.querySelectorAll('[data-unit-toggle]').forEach(b => b.onclick = async () => {
    const u = unitById(+b.dataset.unitToggle);
    try { await patch('units', '?id=eq.' + u.id, { active: u.active === false });
      await loadData(); renderSchool(); toast(u.active === false ? 'Unidade reativada.' : 'Unidade desativada (turmas dela somem do seletor).'); }
    catch (e) { toast(e.message); }
  });
  el.querySelectorAll('[data-profile-unit]').forEach(sel => sel.onchange = async () => {
    try {
      await patch('profiles', '?id=eq.' + sel.dataset.profileUnit,
        { unit_id: sel.value ? +sel.value : null });
      await audit('Mudou unidade do usuário', sel.dataset.profileUnit);
      await loadData(); renderSchool(); toast('Unidade do usuário atualizada.');
    } catch (e) { toast(e.message); renderSchool(); }
  });
  el.querySelectorAll('[data-reset-pass]').forEach(b => b.onclick = () => withAuth(b, async () => {
    const p = profiles.find(x => x.id === b.dataset.resetPass);
    if (!confirm('Gerar código para ' + (p.name || p.email) + ' redefinir a senha?\n\n' +
      'Sem e-mail: eu monto a mensagem pronta com o código e você manda no WhatsApp. ' +
      'A pessoa digita e-mail, cria a senha nova e digita o código.')) return;
    const classIds = teacherClasses.filter(t => t.profile_id === p.id)
      .map(t => t.class_id);
    try { await resetAccessByCode(p, classIds);
      toast('Código gerado e mensagem copiada — manda para a pessoa. 🎉');
      renderSchool(); }
    catch (e) { toast('Não gerou: ' + e.message); }
  }));
  el.querySelectorAll('[data-inv-copy]').forEach(b => b.onclick = async () => {
    const i = invites.find(x => x.id === +b.dataset.invCopy);
    if (!i.access_code) {
      try { const r = await generateInviteCode(i.id);
        showInviteWelcome(i, r.code); renderSchool(); return; }
      catch (e) { return toast(e.message); }
    }
    showInviteWelcome(i, i.access_code);
  });
  el.querySelectorAll('[data-inv-regen]').forEach(b => b.onclick = async () => {
    const i = invites.find(x => x.id === +b.dataset.invRegen);
    if (!confirm('Gerar um código NOVO para ' + (i.name || i.email) + '?\n\nO código antigo para de funcionar na hora. Mande a nova mensagem de boas-vindas para a pessoa.')) return;
    try { const r = await generateInviteCode(i.id);
      await audit('Gerou código de acesso novo', i.email);
      showInviteWelcome(i, r.code); renderSchool(); }
    catch (e) { toast(e.message); }
  });
  const invRoleSel = $('#invRole');
  const syncInvClasses = () => {
    const box = $('#invClasses');
    if (box) box.classList.toggle('hidden', ['protecao','secretaria'].includes(invRoleSel.value));
  };
  invRoleSel.onchange = () => { syncInvClasses();
    // Padrão do papel: professor já vem bloqueado nos itens sensíveis.
    MODULE_PERMS.forEach(([k]) => {
      const cb = el.querySelector(`[data-perm="inv:${k}"]`);
      if (cb) cb.checked = defaultModulePerm(invRoleSel.value, k);
    });
    const all = el.querySelector('[data-perm-all="inv"]');
    if (all) all.checked = false;
  }; syncInvClasses(); bindPermAll(el);
  $('#invSave').onclick = () => withAuth($('#invSave'), async () => {
    const email = $('#invEmail').value.trim().toLowerCase();
    if (!email.includes('@')) return toast('Digite um e-mail válido.');
    const role = $('#invRole').value;
    if (!isSuperAdm() && role === 'adm')
      return toast('Só o ADM convida outro ADM. A coordenação convida todo o resto.');
    const classIds = ['protecao','secretaria'].includes(role) ? []
      : [...el.querySelectorAll('[data-inv-class]:checked')].map(cb => +cb.dataset.invClass);
    try {
      const role2 = $('#invRole2')?.value || '';
      if (!isSuperAdm() && role2 === 'adm')
        return toast('Só o ADM convida outro ADM.');
      const row = { email, name: $('#invName').value.trim(),
        subject: $('#invSubject')?.value.trim() || '', role,
        shift: $('#invShift')?.value || '', role2,
        shift2: role2 ? ($('#invShift2')?.value || '') : '',
        class_ids: classIds, created_by: profile.name || profile.email,
        permissions: collectPermissions(el, 'inv'),
        all_classes: !!$('#invAllClasses')?.checked &&
          !['protecao','secretaria'].includes(role) };
      const invUnit = $('#invUnit')?.value;
      if (invUnit) row.unit_id = +invUnit;
      try { await upsert('invited_users', [row], 'email'); }
      catch (e) {
        if (!/unit_id|must_change|subject|all_classes|shift|role2|permissions/.test(e.message)) throw e;
        delete row.unit_id; delete row.subject; delete row.all_classes;
        delete row.permissions;
        delete row.shift; delete row.role2; delete row.shift2;
        await upsert('invited_users', [row], 'email');
        toast('Convite salvo sem turno/2º cargo: rode o SQL atualizar-2026-12-27d.sql no Supabase.');
      }
      await audit('Convidou usuário', email + ' como ' + roleLabel(role));
      const savedRows = await rest('invited_users',
        '?select=*&email=eq.' + encodeURIComponent(email)).catch(() => []);
      const savedInvite = savedRows[0];
      if (savedInvite) {
        try {
          const r = await generateInviteCode(savedInvite.id);
          showInviteWelcome({ ...savedInvite, name: row.name, role,
            role2: row.role2 }, r.code);
          toast('Convite salvo e código gerado. Mensagem de boas-vindas copiada — manda no WhatsApp. 🎉');
        } catch (e) {
          toast('Convite salvo, mas não gerei o código: ' + e.message +
            ' Gere depois em Convites pendentes → Gerar código novo.');
        }
      } else {
        toast('Convite salvo. Gere o código em Convites pendentes.');
      }
      renderSchool();
    } catch (e) { throw e; }
  });
  el.querySelectorAll('[data-inv-del]').forEach(b => b.onclick = async () => {
    try { await del('invited_users', '?id=eq.' + b.dataset.invDel);
      await loadData(); renderSchool(); toast('Convite excluído.'); }
    catch (e) { toast('Não excluiu: ' + dbErrorPT(e) +
      ' Se persistir, rode o SQL atualizar-2026-12-27d.sql.'); }
  });
  el.querySelectorAll('[data-role]').forEach(sel => sel.onchange = async () => {
    try {
      await patch('profiles', '?id=eq.' + sel.dataset.role,
        { role: sel.value, active_role: sel.value });
      try { await upsert('user_roles',
        [{ profile_id: sel.dataset.role, role: sel.value, shift: '' }],
        'profile_id,role,shift'); } catch {}
      await audit('Mudou papel', sel.dataset.role + ' -> ' + roleLabel(sel.value));
      await loadData(); renderSchool(); toast('Papel atualizado. ✅');
    } catch (e) { toast('Não trocou: ' + dbErrorPT(e) +
      ' Se persistir, rode o SQL atualizar-2026-12-27d.sql.'); renderSchool(); }
  });
  el.querySelectorAll('[data-profile-save]').forEach(b => b.onclick = async () => {
    const id = b.dataset.profileSave;
    try {
      await patch('profiles', '?id=eq.' + id, {
        name: el.querySelector(`[data-pname="${id}"]`)?.value.trim() || '',
        subject: el.querySelector(`[data-psubject="${id}"]`)?.value.trim() || '' });
      await audit('Editou usuário', id);
      await loadData(); renderSchool(); toast('Usuário atualizado. ✅');
    } catch (e) { toast('Não salvou: ' + dbErrorPT(e)); }
  });
  el.querySelectorAll('[data-profile-toggle]').forEach(b => b.onclick = async () => {
    const p = profiles.find(x => x.id === b.dataset.profileToggle);
    try {
      await patch('profiles', '?id=eq.' + p.id, { active: p.active === false });
      await audit(p.active === false ? 'Reativou conta' : 'Desativou conta', p.email);
      await loadData(); renderSchool();
      toast(p.active === false ? 'Conta reativada. ✅' : 'Conta desativada: a pessoa não entra mais até reativar. ⏸');
    } catch (e) { toast('Não fez: rode o SQL atualizar-2026-12-27d.sql. (' + dbErrorPT(e) + ')'); }
  });
  el.querySelectorAll('[data-profile-del]').forEach(b => b.onclick = async () => {
    const p = profiles.find(x => x.id === b.dataset.profileDel);
    if (!confirm('Remover a conta de ' + (p.name || p.email) + '?\n\n' +
      'Ela perde o acesso ao app na hora. Para voltar, é só convidar o e-mail de novo em Usuários.')) return;
    try {
      await del('profiles', '?id=eq.' + p.id);
      await audit('Removeu conta', p.email);
      await loadData(); renderSchool(); toast('Conta removida. 🗑');
    } catch (e) { toast('Não removeu: ' + dbErrorPT(e) +
      ' Se persistir, rode o SQL atualizar-2026-12-27d.sql.'); }
  });
  el.querySelectorAll('[data-role-add]').forEach(b => b.onclick = async () => {
    const id = b.dataset.roleAdd;
    const role = el.querySelector(`[data-role-add-sel="${id}"]`)?.value;
    const shift = el.querySelector(`[data-role-add-shift="${id}"]`)?.value || '';
    try {
      await upsert('user_roles', [{ profile_id: id, role, shift }],
        'profile_id,role,shift');
      await audit('Adicionou cargo', id + ' -> ' + roleLabel(role) + (shift ? ' ' + shift : ''));
      await loadData(); renderSchool();
      toast('Cargo adicionado: a pessoa troca em 🔄 Meu cargo, no topo do app. ✅');
    } catch (e) { toast('Não adicionou: rode o SQL atualizar-2026-12-27d.sql. (' + dbErrorPT(e) + ')'); }
  });
  el.querySelectorAll('[data-role-del]').forEach(b => b.onclick = async () => {
    const [id, role, shift] = b.dataset.roleDel.split('|');
    if (!confirm('Retirar o cargo ' + roleLabel(role) + (shift ? ' · ' + shift : '') + ' desta pessoa?')) return;
    try {
      await del('user_roles', '?profile_id=eq.' + id + '&role=eq.' + role +
        '&shift=eq.' + encodeURIComponent(shift || ''));
      await audit('Retirou cargo', id + ' -> ' + roleLabel(role));
      await loadData(); renderSchool(); toast('Cargo retirado.');
    } catch (e) { toast(dbErrorPT(e)); }
  });
  el.querySelectorAll('[data-all-classes]').forEach(cb => cb.onchange = async () => {
    try {
      await patch('profiles', '?id=eq.' + cb.dataset.allClasses,
        { all_classes: cb.checked });
      await audit(cb.checked ? 'Liberou todas as turmas' : 'Retirou todas as turmas',
        cb.dataset.allClasses);
      toast(cb.checked ? 'Todas as turmas liberadas. ✅' : 'Liberação de todas as turmas retirada.');
    } catch (e) { cb.checked = !cb.checked;
      toast('Não salvou: rode o SQL atualizar-2026-12-27c.sql. (' + e.message + ')'); }
  });
  el.querySelectorAll('[data-tc]').forEach(cb => cb.onchange = async () => {
    const [pid, cid] = cb.dataset.tc.split(':');
    try {
      if (cb.checked) await insert('teacher_classes', [{ profile_id: pid, class_id: +cid }]);
      else await del('teacher_classes', `?profile_id=eq.${pid}&class_id=eq.${cid}`);
      toast('Turmas do professor atualizadas.');
    } catch (e) { toast(e.message); renderSchool(); }
  });
  el.querySelectorAll('[data-perm-save]').forEach(b => b.onclick = async () => {
    const id = b.dataset.permSave;
    const person = profiles.find(x => x.id === id);
    if (!isSuperAdm() && person?.role === 'adm')
      return toast('Só o ADM altera as permissões do ADM.');
    try {
      await patch('profiles', '?id=eq.' + id,
        { permissions: collectPermissions(el, 'p-' + id) });
      await audit('Alterou permissões', person?.email || id);
      await loadData(); renderSchool();
      toast('Permissões salvas. A pessoa vê a mudança ao atualizar o app. 🔐');
    } catch (e) { toast('Não salvou: rode o SQL atualizar-2026-12-27f.sql. (' + dbErrorPT(e) + ')'); }
  });
  el.querySelectorAll('[data-inv-perm-save]').forEach(b => b.onclick = async () => {
    const id = b.dataset.invPermSave;
    try {
      await patch('invited_users', '?id=eq.' + id,
        { permissions: collectPermissions(el, 'invid-' + id) });
      await audit('Alterou permissões do convite', String(id));
      renderSchool(); toast('Permissões do convite salvas. 🔐');
    } catch (e) { toast('Não salvou: rode o SQL atualizar-2026-12-27f.sql. (' + dbErrorPT(e) + ')'); }
  });
  $('#resetGo').onclick = async () => {
    const r = await rpc('guardian_reset', { p_guardian_cpf: $('#resetCpf').value });
    toast(r.ok ? 'Senha apagada. O responsável refaz o primeiro acesso.' : r.error);
  };
}

/* ---------- Modais: turma, aluno, ficha ---------- */
/* Excluir turma / limpar eletiva (só coordenação/ADM).
   Excluir: apaga a turma, matrículas nela e a chamada dela;
   alunos NÃO são apagados e notificações/mediações/acompanhamentos/
   encaminhamentos ficam no histórico do aluno (sem a turma).
   Limpar eletiva: tira os alunos e a chamada da especial,
   mantém a turma (e não mexe na turma regular de ninguém). */
async function deleteClassFlow(classId) {
  const c = classById(classId); if (!c) return;
  if (!isAdmRole()) return toast('Só a coordenação/ADM exclui turma.');
  const nStudents = classStudents(classId).length;
  const nAtt = state.attendance.filter(a => a.class_id === classId).length;
  const typed = prompt('EXCLUIR a turma ' + classLabel(c) + ' (' + c.year + ')?\n\n' +
    '• Saem ' + nStudents + ' aluno(s) desta turma (os alunos NÃO são apagados)\n' +
    '• Apaga a chamada desta turma (' + nAtt + ' registro(s))\n' +
    '• Notificações / Mediações, acompanhamentos e encaminhamentos ficam no histórico do aluno\n\n' +
    'Para confirmar, digite EXCLUIR:');
  if (typed !== 'EXCLUIR') return toast('Exclusão cancelada.');
  try {
    const r = await rpc('delete_class_cascade', { p_class_id: classId });
    if (!r?.ok) throw new Error(r?.error || 'Não excluiu.');
    await audit('Excluiu turma', classLabel(c) + ' ' + c.year);
    closeModal(); ui.classId = null; ui.view = 'painel';
    await loadData(); renderSchool();
    toast('Turma ' + classLabel(c) + ' excluída. Alunos e histórico preservados. 🗑');
  } catch (e) {
    toast('Não excluiu: ' + dbErrorPT(e) +
      ' Rode o SQL atualizar-2026-12-27f.sql no Supabase.');
  }
}
async function clearSpecialFlow(classId) {
  const c = classById(classId); if (!c) return;
  if (!isAdmRole()) return toast('Só a coordenação/ADM limpa a eletiva.');
  if (!confirm('LIMPAR a eletiva ' + classLabel(c) + '?\n\n' +
    'Tira todos os alunos e apaga a chamada desta turma especial.\n' +
    'A turma continua existindo e a turma regular dos alunos não muda.')) return;
  try {
    const r = await rpc('clear_special_class', { p_class_id: classId });
    if (!r?.ok) throw new Error(r?.error || 'Não limpou.');
    await audit('Limpou eletiva', classLabel(c));
    closeModal(); await loadData(); renderSchool();
    toast('Eletiva ' + classLabel(c) + ' limpa: sem alunos e sem chamada. 🧹');
  } catch (e) {
    toast('Não limpou: ' + dbErrorPT(e) +
      ' Rode o SQL atualizar-2026-12-27f.sql no Supabase.');
  }
}
function editClassModal(classId) {
  const c = classById(classId); if (!c) return;
  modal(`<h3>✏️ Editar turma — ${esc(classLabel(c))}</h3>
    <label>Nome</label><input id="ecName" value="${esc(c.name)}">
    <label>Série / descrição</label><input id="ecGrade" value="${esc(c.grade || '')}">
    <label>Período</label><select id="ecShift">${shiftOptions(c.shift)}</select>
    ${Array.isArray(state.units) && isAdmRole() ? `<label>Unidade</label><select id="ecUnit">${unitOptions(c.unit_id, 'Sem unidade')}</select>` : ''}
    <button id="ecSave">Salvar turma</button>
    ${isAdmRole() ? `${isSpecial(c) ? '<button class="secondary" id="ecClear">🧹 Limpar eletiva (alunos e chamada)</button>' : ''}
    <button class="danger" id="ecDelete">🗑 Excluir esta turma</button>
    <p class="muted">Excluir apaga a turma e a chamada dela; alunos e histórico (notificações/mediações/acompanhamentos) ficam preservados.</p>` : ''}`);
  const ecDel = $('#ecDelete'); if (ecDel) ecDel.onclick = () => deleteClassFlow(c.id);
  const ecClr = $('#ecClear'); if (ecClr) ecClr.onclick = () => clearSpecialFlow(c.id);
  $('#ecSave').onclick = async () => {
    try {
      const ecRow = { name: $('#ecName').value.trim() || c.name, grade: $('#ecGrade').value, shift: $('#ecShift').value };
      if ($('#ecUnit')) ecRow.unit_id = $('#ecUnit').value ? +$('#ecUnit').value : null;
      try { await patch('classes', '?id=eq.' + c.id, ecRow); }
      catch (e) { if (!/unit_id/.test(e.message)) throw e; delete ecRow.unit_id; await patch('classes', '?id=eq.' + c.id, ecRow); }
      await audit('Editou turma', c.name + ' · ' + ($('#ecShift').value || 'sem período'));
      closeModal(); await loadData(); renderSchool(); toast('Turma atualizada.');
    } catch (e) { toast(e.message); }
  };
}
function newClassModal(special) {
  modal(special
    ? `<h3>⭐ Nova turma especial em ${ui.year}</h3>
    <p class="muted">Para eletivas ou dias especiais: alunos de várias salas misturados, sem sair da turma regular deles.</p>
    <label>Nome (ex.: Eletiva Robótica)</label><input id="ncName" placeholder="Eletiva Robótica">
    <label>Período</label><select id="ncShift">${shiftOptions('')}</select>
    ${Array.isArray(state.units) ? `<label>Unidade</label><select id="ncUnit" ${isAdmRole() ? '' : 'disabled'}>${unitOptions(effectiveUnitId() || profile.unit_id, '')}</select>` : ''}
    <button id="ncSave">Criar turma especial e escolher alunos</button>`
    : `<h3>Nova turma em ${ui.year}</h3>
    <label>Nome (ex.: 9A)</label><input id="ncName">
    <label>Série</label><input id="ncGrade" placeholder="9º ano">
    <label>Período</label><select id="ncShift">${shiftOptions('')}</select>
    ${Array.isArray(state.units) ? `<label>Unidade</label><select id="ncUnit">${unitOptions(effectiveUnitId() || profile.unit_id, '')}</select>` : ''}
    <button id="ncSave">Criar turma</button>`);
  $('#ncSave').onclick = async () => {
    const name = $('#ncName').value.trim();
    if (!name) return toast('Digite o nome da turma.');
    try {
      const row = special
        ? { year: ui.year, name, grade: 'Eletiva/Dia especial', shift: $('#ncShift').value, kind: 'especial', created_by: profile.id }
        : { year: ui.year, name, grade: $('#ncGrade').value, shift: $('#ncShift').value };
      if ($('#ncUnit')?.value) row.unit_id = +$('#ncUnit').value;
      let c;
      try { [c] = await insert('classes', [row]); }
      catch (e) {
        if (!/created_by|unit_id/.test(e.message)) throw e;
        delete row.created_by; delete row.unit_id; [c] = await insert('classes', [row]);
      }
      // Professor criador fica liberado na própria eletiva automaticamente.
      if (special && !isAdmRole()) {
        try { await insert('teacher_classes', [{ profile_id: profile.id, class_id: c.id }]); }
        catch (e) { toast('Turma criada, mas não consegui liberar você nela: ' + e.message + ' Rode o SQL atualizar-acompanhamento.sql e peça à coordenação.'); }
      }
      ui.classId = c.id; await loadData(); renderSchool();
      if (special) { toast('Turma especial criada. Agora marque os alunos.'); manageSpecialModal(c.id); }
      else closeModal();
    } catch (e) {
      toast(special && /kind/.test(e.message)
        ? 'Falta ativar no banco: rode o SQL atualizar-acompanhamento.sql (ou o CORRIGIR-portal-pais.sql) no Supabase e tente de novo.'
        : e.message);
    }
  };
}
// Gerenciar alunos da turma especial: buscar, filtrar por turma de origem,
// marcar/desmarcar alunos de várias salas e salvar.
function manageSpecialModal(classId) {
  const cls = classById(classId);
  if (!isSpecial(cls)) return;
  if (!Array.isArray(state.specialStudents)) {
    modal(`<h3>⭐ ${esc(cls.name)}</h3>
      <p class="imp-alert"><b>Turma especial ainda não ativada no banco.</b>
      Rode o SQL <b>atualizar-turma-especial.sql</b> no SQL Editor do Supabase (Correr) e recarregue o app.</p>`);
    return;
  }
  const selected = new Set(state.specialStudents.filter(sc => sc.class_id === classId).map(sc => sc.student_id));
  const regularClasses = sortClasses(state.classes.filter(c => c.year === ui.year && !isSpecial(c)));
  // Candidatos: alunos matriculados nas turmas regulares do ano (+ quem já é membro)
  const originOf = sid => studentClass(sid);
  const candidateIds = new Set([
    ...state.enrollments.filter(e => e.year === ui.year).map(e => e.student_id),
    ...selected,
  ]);
  const candidates = [...candidateIds].map(id => studentById(id)).filter(Boolean)
    .map(st => ({ st, origin: originOf(st.id) }))
    .sort((a, b) => cmpClass(a.origin.c, b.origin.c)
      || (a.origin.call ?? 999) - (b.origin.call ?? 999) || a.st.name.localeCompare(b.st.name));
  modal(`<h3>⭐ Gerenciar alunos — ${esc(cls.name)}</h3>
    <p class="muted">Marque alunos de <b>várias salas</b>. Eles continuam na turma regular deles;
    aqui é só a lista da eletiva / dia especial. <span id="msCount"></span></p>
    <div class="row">
      <label style="flex:2">Buscar aluno <input id="msSearch" placeholder="Digite o nome…"></label>
      <label style="flex:1">Turma de origem
        <select id="msOrigin"><option value="">Todas as turmas</option>
        ${regularClasses.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}
        <option value="none">Sem turma regular</option></select></label>
    </div>
    <div id="msList" class="ms-list"></div>
    <button id="msSave">Salvar alunos da turma especial</button>`);
  const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const renderList = () => {
    const q = norm($('#msSearch').value);
    const originFilter = $('#msOrigin').value;
    const shown = candidates.filter(({ st, origin }) =>
      (!q || norm(st.name).includes(q))
      && (!originFilter || (originFilter === 'none' ? !origin.c : origin.c?.id === +originFilter)));
    $('#msCount').textContent = selected.size + ' aluno(s) marcado(s).';
    $('#msList').innerHTML = shown.map(({ st, origin }) => `
      <label class="checkline ms-row">
        <input type="checkbox" data-ms="${st.id}" ${selected.has(st.id) ? 'checked' : ''}>
        <span><b>${esc(st.name)}</b>
        <span class="muted">— ${origin.c ? 'turma ' + esc(origin.c.name) + ' · nº ' + (origin.call === 999 ? '—' : origin.call) : 'sem turma regular'}</span></span>
      </label>`).join('') || '<p class="muted">Nenhum aluno nesse filtro.</p>';
    document.querySelectorAll('[data-ms]').forEach(cb => cb.onchange = () => {
      if (cb.checked) selected.add(+cb.dataset.ms); else selected.delete(+cb.dataset.ms);
      $('#msCount').textContent = selected.size + ' aluno(s) marcado(s).';
    });
  };
  $('#msSearch').oninput = renderList;
  $('#msOrigin').onchange = renderList;
  renderList();
  $('#msSave').onclick = async () => {
    const before = new Set(state.specialStudents.filter(sc => sc.class_id === classId).map(sc => sc.student_id));
    const toAdd = [...selected].filter(id => !before.has(id));
    const toRemove = [...before].filter(id => !selected.has(id));
    try {
      if (toAdd.length) await upsert('special_class_students',
        toAdd.map(id => ({ class_id: classId, student_id: id,
          added_by: profile.name || profile.email })), 'class_id,student_id');
      for (const id of toRemove)
        await del('special_class_students', `?class_id=eq.${classId}&student_id=eq.${id}`);
      await audit('Turma especial', cls.name + ': ' + selected.size + ' aluno(s)');
      closeModal(); await loadData(); renderSchool();
      toast('Turma especial atualizada: ' + selected.size + ' aluno(s).');
    } catch (e) { toast(e.message); }
  };
}
function studentModal(s) {
  const isAdm = isCadastroRole(); // secretaria edita cadastro completo
  modal(`<h3>${s ? 'Editar aluno' : 'Novo aluno'} ${ui.classId ? '— turma ' + esc(classLabel(classById(ui.classId))) : ''}</h3>
    <label>Nome</label><input id="stName" value="${esc(s?.name || '')}">
    <label>Matrícula</label><input id="stEnroll" value="${esc(s?.enrollment || '')}">
    <label>Número de chamada</label><input id="stCall" type="number" value="${s?.call_number ?? ''}">
    ${isAdm ? `<label>CPF do aluno</label><input id="stCpf" value="${esc(s?.cpf || '')}">
    <label>Data de nascimento</label><input id="stBirth" type="date" value="${s?.birth_date || ''}">
    <label>Endereço</label><input id="stAddress" value="${esc(s?.address || '')}">` : ''}
    <label>Responsável</label><input id="stGName" value="${esc(s?.guardian_name || '')}">
    ${isAdm ? `<label>CPF do responsável (acesso automático ao portal dos pais)</label><input id="stGCpf" inputmode="numeric" placeholder="000.000.000-00" value="${esc(s?.guardian_cpf || '')}">
    <p class="muted" id="stGCpfHint"></p>
    <label>E-mail do responsável</label><input id="stGEmail" value="${esc(s?.guardian_email || '')}">` : ''}
    <label>Telefone do responsável</label><input id="stGPhone" value="${esc(s?.guardian_phone || '')}">
    <button id="stSave">Salvar</button>`);
  const cpfHint = () => {
    const hint = $('#stGCpfHint'); if (!hint) return;
    const v = $('#stGCpf').value;
    hint.innerHTML = !digits(v) ? 'Sem CPF: responsável sem acesso ao portal.'
      : cpfValido(v) ? '✅ <b>Acesso ao portal dos pais ativo</b>: login = este CPF, senha inicial <b>123456</b> (sem precisar de autorização da coordenação).'
      : '⚠ CPF inválido: confira os números — com CPF válido o acesso ao portal é automático.';
  };
  if ($('#stGCpf')) { $('#stGCpf').oninput = cpfHint; cpfHint(); }
  $('#stSave').onclick = async () => {
    const body = { name: $('#stName').value.trim(), enrollment: $('#stEnroll').value.trim(),
      guardian_name: $('#stGName').value, guardian_phone: $('#stGPhone').value };
    if (isAdm) {
      if (digits($('#stGCpf').value) && !cpfValido($('#stGCpf').value))
        return toast('CPF do responsável inválido: confira os números. Com CPF válido, o acesso ao portal dos pais é automático (123456).');
      Object.assign(body, { cpf: digits($('#stCpf').value), birth_date: $('#stBirth').value || null,
        address: $('#stAddress').value, guardian_cpf: digits($('#stGCpf').value), guardian_email: $('#stGEmail').value });
    }
    try {
      let stu;
      if (s) [stu] = await patch('students', '?id=eq.' + s.id, body);
      else [stu] = await insert('students', [body]);
      if (isSpecial(classById(ui.classId))) {
        // Turma especial selecionada: entra na lista da especial,
        // sem mexer na matrícula da turma regular.
        await upsert('special_class_students', [{ class_id: ui.classId, student_id: stu.id,
          added_by: profile.name || profile.email }], 'class_id,student_id');
      } else if (ui.classId) await upsert('enrollments', [{ student_id: stu.id, class_id: ui.classId,
        year: ui.year, call_number: $('#stCall').value ? +$('#stCall').value : null }], 'student_id,year');
      await audit(s ? 'Editou aluno' : 'Cadastrou aluno', body.name);
      closeModal(); await loadData(); renderSchool();
      if (isAdm && body.guardian_cpf) toast('Aluno salvo. ✅ Acesso ao portal dos pais ativo: CPF do responsável + 123456.');
    } catch (e) { toast(dbErrorPT(e)); }
  };
}
/* ---------- Observação oral do professor ---------- */
const OBS_TOPICS = {
  'Comportamento': ['Atrapalha a aula','Conversa muito','Celular em aula','Desrespeito','Bullying / xingamentos','Saiu sem permissão','Dormiu em aula'],
  'Aprendizagem e rotina': ['Não faz as atividades','Sem material','Chegou atrasado(a)','Sem uniforme','Não entregou tarefa','Dificuldade no conteúdo'],
  'Positivo (elogio)': ['Participou bem','Ajudou os colegas','Boa evolução','Capricho nas atividades'],
};
// Observações que EU posso ver (o banco já filtra; aqui reforça: professor só as dele)
const visibleObservations = sid => (state.observations || [])
  .filter(o => o.student_id === sid && (isAdmRole() || o.teacher_id === profile?.id))
  .sort((a, b) => b.date.localeCompare(a.date) || String(b.created_at).localeCompare(String(a.created_at)));
const obsLine = o => `${fmtDate(o.date)} — ${esc(o.topics)}${o.detail ? ' · ' + esc(o.detail) : ''} <span class="muted">(${esc(o.teacher_name || 'professor')}${o.include_conselho ? ' · vai ao Conselho' : ''})</span>`;

// Clique no nome na Chamada: falta do dia + observação oral com tópicos clicáveis.
function studentDayModal(sid, classId) {
  const s = studentById(sid); if (!s) return;
  const cid = classId || ui.classId || studentClass(sid).c?.id || null;
  const falta = state.attendance.some(a => a.student_id === sid && a.class_id === cid && a.date === ui.date && a.status === 'falta');
  const transferido = isTransferredStudent(sid);
  const obs = visibleObservations(sid);
  modal(`<h3>${esc(s.name)}${transferido ? ' <span class="badge transferred-badge">transferido</span>' : ''}</h3>
    <p class="muted">Turma ${esc(classLabel(classById(cid) || studentClass(sid).c))} · ${fmtDate(ui.date)} ·
    ${transferido ? '<span class="badge transferred-badge">Transferido — sem opção de marcar falta</span>' : (falta ? '<span class="badge vermelha">FALTA hoje</span>' : '<span class="badge ok">Presente hoje</span>')}</p>
    ${transferido ? '' : `<button id="sdToggle" class="${falta ? 'secondary' : 'danger'}">${falta ? 'Desfazer falta de hoje' : 'Marcar falta de hoje'}</button>`}
    <button id="sdFicha" class="secondary">Ver ficha completa</button>
    ${isSecretaria() ? '' : `<button id="sdAcomp" class="secondary">📋 Acompanhamentos</button>
    ${canModule('alerta') ? '<button id="sdBusca" class="secondary">🔎 Busca ativa / retorno</button>' : ''}
    <button id="sdAlert" class="secondary">⚠️ Alerta pedagógico</button>
    ${isAdmRole() ? '' : '<button id="sdRefer">📨 Encaminhar para a coordenação</button>'}`}
    ${isCadastroRole() ? '<button id="sdEdit">✏️ Editar contato / cadastro</button>' : ''}
    <h4>Faltas e justificativas (${absencesOf(sid).length})</h4>
    ${absencesOf(sid).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10).map(absenceLineHtml).join('')
      || '<p class="muted">Nenhuma falta registrada.</p>'}
    ${absencesOf(sid).length > 10 ? '<p class="muted">Mostrando as 10 faltas mais recentes; todas estão na ficha completa.</p>' : ''}
    ${isSecretaria() ? '<p class="muted">🗂 Secretaria: observações orais e acompanhamento pedagógico são do professor/coordenação. Você cuida de cadastro, contatos, faltas/justificativas e Conselho/Rede.</p>' : `<h4>Observação oral (notificação/mediação oral / elogio)</h4>
    <p class="muted">Clique nos tópicos (pode marcar vários). ${isAdmRole() ? 'Coordenação/ADM vê as observações de todos os professores.' : 'Você vê só as suas observações; a coordenação vê todas.'}</p>
    ${Object.entries(OBS_TOPICS).map(([cat, items]) => `<p class="occ-cat">${esc(cat)}</p>
      <div class="chips">${items.map(i => `<button type="button" class="chip${cat.startsWith('Positivo') ? ' chip-pos' : ''}" data-obs="${esc(i)}">${esc(i)}</button>`).join('')}</div>`).join('')}
    <label>Detalhe (opcional)</label><input id="obsDetail" placeholder="Ex.: terceira vez na semana, conversei com ele(a)">
    ${isAdmRole() ? '<label class="checkline"><input type="checkbox" id="obsConselho"> Sair no relatório do Conselho Tutelar (decisão da coordenação/ADM)</label>' : '<p class="muted">Professor não envia ao Conselho Tutelar: quem decide incluir no relatório é a coordenação.</p>'}
    <button id="obsSave">Salvar observação</button>
    <h4>Observações ${isAdmRole() ? 'de todos' : 'suas'} (${obs.length})</h4>
    ${obs.map(o => `<p>${obsLine(o)}
      ${isAdmRole() ? `<button class="secondary" data-obs-conselho="${o.id}" data-on="${o.include_conselho ? 1 : 0}">${o.include_conselho ? 'Retirar do Conselho' : 'Incluir no Conselho'}</button>` : ''}
      ${(o.teacher_id === profile?.id || isAdmRole()) ? `<button class="secondary" data-obs-del="${o.id}">Excluir</button>` : ''}</p>`).join('')
      || '<p class="muted">Nenhuma observação ainda.</p>'}`}`);
  document.querySelectorAll('[data-obs]').forEach(ch => ch.onclick = () => ch.classList.toggle('on'));
  bindAbsenceJustButtons(document, () => studentDayModal(sid, cid));
  $('#sdFicha').onclick = () => fichaModal(sid);
  const _sa = $('#sdAcomp'); if (_sa) _sa.onclick = () => acompanhamentosModal(sid, cid);
  const _sb = $('#sdBusca'); if (_sb) _sb.onclick = () => buscaAtivaModal(sid, cid);
  const _sl = $('#sdAlert'); if (_sl) _sl.onclick = () => alertaPedagogicoModal(sid, cid);
  const _sr = $('#sdRefer');
  if (_sr) _sr.onclick = async () => {
    const detail = prompt('Encaminhar ' + s.name + ' para a coordenação.\nMotivo (opcional):', '');
    if (detail === null) return;
    try {
      await insertAdaptive('student_followups',
        { student_id: sid, class_id: followClassId(sid, cid),
          teacher_id: profile.id, teacher_name: profile.name || profile.email,
          date: ui.date || todayISO(), topics: 'Encaminhado à coordenação',
          detail: detail.trim(), signal: 'azul',
          sent_to_coordination: true, sent_at: new Date().toISOString() },
        ['signal', 'sent_at']);
      await audit('Encaminhou à coordenação', s.name);
      await loadData(); renderSchool(); studentDayModal(sid, cid);
      toast('Encaminhado para a coordenação. 📨 Conta no quantitativo do acompanhamento pedagógico.');
    } catch (e) { toast('Não encaminhou: ' + dbErrorPT(e)); }
  };
  const se = $('#sdEdit'); if (se) se.onclick = () => studentModal({ ...s, call_number: studentClass(sid).call === 999 ? null : studentClass(sid).call });
  const _sdt = $('#sdToggle'); if (_sdt) _sdt.onclick = async () => {
    try {
      await saveAttendance(sid, cid, falta ? 'presente' : 'falta');
      await audit(falta ? 'Desfez falta' : 'Marcou falta', s.name + ' em ' + ui.date);
      await loadData(); renderSchool(); studentDayModal(sid, cid);
    } catch (e) { toast(e.message); }
  };
  const _os = $('#obsSave'); if (_os) _os.onclick = async () => {
    const topics = [...document.querySelectorAll('[data-obs].on')].map(c => c.dataset.obs).join('; ');
    const detail = $('#obsDetail').value.trim();
    if (!topics && !detail) return toast('Clique em um tópico ou escreva o detalhe.');
    try {
      await insert('observations', [{ student_id: sid, class_id: cid, teacher_id: profile.id,
        teacher_name: profile.name || profile.email, date: ui.date, topics, detail,
        include_conselho: isAdmRole() ? !!$('#obsConselho')?.checked : false }]);
      await audit('Observação oral', s.name + ': ' + (topics || detail));
      await loadData(); renderSchool(); studentDayModal(sid, cid);
      toast('Observação salva.');
    } catch (e) { toast('Não salvou: ' + e.message + ' (rodou o SQL de atualização?)'); }
  };
  document.querySelectorAll('[data-obs-conselho]').forEach(b => b.onclick = async () => {
    try {
      await patch('observations', '?id=eq.' + b.dataset.obsConselho, { include_conselho: b.dataset.on !== '1' });
      await loadData(); renderSchool(); studentDayModal(sid, cid);
      toast(b.dataset.on === '1' ? 'Observação retirada do Conselho.' : 'Observação incluída no Conselho.');
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('[data-obs-del]').forEach(b => b.onclick = async () => {
    try {
      await del('observations', '?id=eq.' + b.dataset.obsDel);
      await loadData(); renderSchool(); studentDayModal(sid, cid); toast('Observação excluída.');
    } catch (e) { toast(e.message); }
  });
}

/* ---------- Acompanhamento do aluno + alerta pedagógico ----------
   Acompanhamento é registro do dia a dia do professor: NUNCA entra no
   relatório do Conselho Tutelar (na observação oral, só a coordenação/ADM
   decide incluir no Conselho; professor nunca envia). Professor vê só os dele; ADM/coordenação
   veem todos; responsável não vê. */
const FOLLOW_TOPICS = {
  'Aprendizagem': ['Faltando conteúdos','Não fez a prova','Devendo trabalho avaliativo','Dificuldade no conteúdo','Não entregou tarefa','Não fez as atividades','Precisa de reforço','Boa evolução','Participou bem'],
  'Rotina e organização': ['Sem material','Chegou atrasado(a)','Faltas frequentes','Saiu sem permissão','Dormiu em aula'],
  'Comportamento e convivência': ['Atrapalhando a aula','Celular em aula','Conversa muito','Desrespeito','Bullying / xingamentos','Ajudou os colegas','Capricho nas atividades'],
  'Família e rede de apoio': ['Família acionada','Aguardando retorno da família','Encaminhado à coordenação','Encaminhado à rede (saúde/assistência)'],
};
const ALERT_TOPICS = ['Trabalhos pendentes','Prova / recuperação','Atividades não entregues','Material / uniforme','Assinatura do responsável','Conversa com a família','Outro assunto pedagógico'];
const visibleFollowups = sid => (Array.isArray(state.followups) ? state.followups : [])
  .filter(f => f.student_id === sid && (isAdmRole() || f.teacher_id === profile?.id))
  .sort((a, b) => b.date.localeCompare(a.date) || String(b.created_at).localeCompare(String(a.created_at)));
const visibleAlerts = sid => (Array.isArray(state.pedAlerts) ? state.pedAlerts : [])
  .filter(a => (sid == null || a.student_id === sid) && (isAdmRole() || a.teacher_id === profile?.id))
  .sort((a, b) => b.date.localeCompare(a.date) || String(b.created_at).localeCompare(String(a.created_at)));
const followLine = f => `${signalBadge(f.signal)} ${fmtDate(f.date)} — ${esc(f.topics)}${f.detail ? ' · ' + esc(f.detail) : ''}
  <span class="muted">(${esc(f.teacher_name || 'professor')}${f.sent_to_coordination ? ' · 📨 enviado à coordenação' : ''}${f.sent_to_parent ? ' · 👨‍👩‍👧 tópicos enviados ao portal dos pais' : ''})</span>`;
// Limite: 1 envio de tópicos ao portal dos pais por dia, por aluno.
const parentSentToday = sid => (Array.isArray(state.followups) ? state.followups : [])
  .some(f => f.student_id === sid && f.sent_to_parent &&
    (f.parent_sent_date || String(f.sent_parent_at || '').slice(0, 10)) === todayISO());
function msgAlertaPedagogico(s, a) {
  return withPortalLink(`Olá, ${s.guardian_name || 'responsável'}! Aqui é da ${state.settings.school_name || 'escola'}. ` +
    `BILHETE DA COORDENAÇÃO: ${s.name}, da turma ${studentClass(s.id).c?.name || ''}, precisa procurar o(a) professor(a) ` +
    `${a.teacher_name || ''} por pendências pedagógicas${a.topics ? ' (' + a.topics + ')' : ''}` +
    `${a.detail ? ' — ' + a.detail : ''}. Pedimos que ele(a) procure o(a) professor(a) na escola. Obrigado!`, 'Acompanhe');
}
const acompMigrationWarn = () => Array.isArray(state.followups) ? '' :
  `<p class="imp-alert"><b>Falta ativar no banco:</b> rode o SQL <b>atualizar-acompanhamento.sql</b>
   (ou o arquivo único <b>CORRIGIR-portal-pais.sql</b>) no SQL Editor do Supabase e recarregue o app.</p>`;


// Turma válida para gravar: a da tela se o professor tem acesso a ela;
// senão a turma regular do aluno; senão nenhuma (o banco confere o aluno).
function followClassId(sid, cid) {
  const mine = id => isAdmRole() || (state.teacherClasses || [])
    .some(tc => tc.profile_id === profile?.id && tc.class_id === id);
  if (cid && mine(cid)) return cid;
  const reg = studentClass(sid).c?.id || null;
  if (reg && mine(reg)) return reg;
  return null;
}
async function sendFollowupToCoordination(id) {
  const { rows } = await patchAdaptive('student_followups', '?id=eq.' + id,
    { sent_to_coordination: true, sent_at: new Date().toISOString() }, ['sent_at']);
  if (!rows?.length)
    throw new Error('O banco não permitiu enviar: este acompanhamento não está liberado para o seu usuário.');
  return rows[0];
}

// Dentro do nome do estudante: ACOMPANHAMENTOS (lista + registrar + enviar)
function acompanhamentosModal(sid, classId) {
  const s = studentById(sid); if (!s) return;
  const cid = classId || studentClass(sid).c?.id || ui.classId || null;
  const list = visibleFollowups(sid);
  modal(`<h3>📋 Acompanhamentos — ${esc(s.name)}</h3>
    <p class="muted">Turma ${esc(classLabel(classById(cid) || studentClass(sid).c))} · registro do dia a dia do professor.
    <b>Não sai no relatório do Conselho Tutelar.</b> Professor <b>não</b> envia ao portal dos pais:
    quem adiciona ao portal dos responsáveis é a <b>coordenação/ADM</b>, só com os <b>tópicos</b>
    (sem o detalhe escrito; limite de 1 por dia por aluno).
    ${isAdmRole() ? 'Coordenação/ADM vê os acompanhamentos de todos os professores e pode adicionar/retirar tópicos do portal dos responsáveis.' : 'Você vê só os seus; envie para a coordenação e ela decide o que vai ao portal dos responsáveis.'}</p>
    ${acompMigrationWarn()}
    <h4>Novo acompanhamento</h4>
    ${Object.entries(FOLLOW_TOPICS).map(([cat, items]) => `<p class="occ-cat">${esc(cat)}</p>
      <div class="chips">${items.map(i => `<button type="button" class="chip" data-follow="${esc(i)}">${esc(i)}</button>`).join('')}</div>`).join('')}
    <label>Detalhe (opcional)</label><input id="followDetail" placeholder="Ex.: conversei com ele(a), combinamos entregar na sexta">
    ${signalSelectHtml('followSignal', 'azul')}
    <p class="muted">${SIGNAL_LEGEND}</p>
    <label class="checkline"><input type="checkbox" id="followSend"> Enviar para a coordenação</label>
    ${isAdmRole() ? `<label class="checkline"><input type="checkbox" id="followSendParent" ${parentSentToday(sid) ? 'disabled' : ''}>
      Adicionar <b>só os tópicos</b> ao portal dos responsáveis (sem o detalhe escrito)
      ${parentSentToday(sid) ? '— já adicionado hoje para este aluno (limite 1/dia)' : ''}</label>` : ''}
    <button id="followSave">Salvar acompanhamento</button>
    <button class="secondary" id="followAlert">⚠️ Alerta pedagógico deste aluno</button>
    <button class="secondary" id="followBusca">🔎 Busca ativa / retorno do aluno</button>
    <h4>Acompanhamentos ${isAdmRole() ? 'de todos os professores' : 'seus'} (${list.length})</h4>
    ${list.map(f => `<p>${followLine(f)}
      ${!f.sent_to_coordination && (f.teacher_id === profile?.id || isAdmRole())
        ? `<button class="secondary" data-follow-send="${f.id}">📨 Enviar para a coordenação</button>` : ''}
      ${isAdmRole() && !f.sent_to_parent && f.topics
        ? `<button class="secondary" data-follow-parent="${f.id}" ${parentSentToday(sid) ? 'disabled title="Já adicionado hoje (limite 1/dia por aluno)"' : ''}>👨‍👩‍👧 Adicionar ao portal dos responsáveis</button>` : ''}
      ${isAdmRole() && f.sent_to_parent
        ? `<button class="secondary" data-follow-parent-remove="${f.id}">Retirar do portal dos responsáveis</button>` : ''}
      ${(f.teacher_id === profile?.id || isAdmRole())
        ? `<button class="secondary" data-follow-del="${f.id}">Excluir</button>` : ''}</p>`).join('')
      || '<p class="muted">Nenhum acompanhamento ainda.</p>'}`);
  document.querySelectorAll('[data-follow]').forEach(ch => ch.onclick = () => ch.classList.toggle('on'));
  $('#followAlert').onclick = () => alertaPedagogicoModal(sid, cid);
  $('#followBusca').onclick = () => buscaAtivaModal(sid, cid);
  $('#followSave').onclick = async () => {
    const btn = $('#followSave');
    if (btn.disabled) return;
    const topics = [...document.querySelectorAll('[data-follow].on')].map(c => c.dataset.follow).join('; ');
    const detail = $('#followDetail').value.trim();
    if (!topics && !detail) return toast('Clique em um tópico ou escreva o detalhe.');
    if (!profile?.id) return toast('Sua sessão não foi reconhecida. Saia e entre de novo.');
    const send = $('#followSend').checked;
    const sendParent = isAdmRole() && !!$('#followSendParent')?.checked;
    if (sendParent && !topics) return toast('Para enviar ao portal dos pais, clique em pelo menos um tópico (vai só o tópico, sem o detalhe).');
    if (sendParent && parentSentToday(sid)) return toast('Já foi enviado um aviso ao portal dos pais hoje para este aluno (limite 1/dia).');
    btn.disabled = true; btn.textContent = 'Salvando…';
    try {
      // Só manda coluna de portal quando é a coordenação enviando:
      // professor não depende dessas colunas para salvar.
      const followRow = { student_id: sid, class_id: followClassId(sid, cid),
        teacher_id: profile.id, teacher_name: profile.name || profile.email,
        date: ui.date || todayISO(), topics, detail,
        signal: $('#followSignal')?.value || 'azul',
        sent_to_coordination: send,
        ...(send ? { sent_at: new Date().toISOString() } : {}),
        ...(sendParent ? { sent_to_parent: true, sent_parent_at: new Date().toISOString(),
                           parent_sent_date: todayISO() } : {}) };
      const { rows, removed } = await insertAdaptive('student_followups', followRow,
        ['signal', 'sent_at', 'sent_to_parent', 'sent_parent_at', 'parent_sent_date']);
      if (!rows?.length)
        throw new Error('O banco não confirmou o salvamento. Confira sua liberação nesta turma.');
      await audit('Acompanhamento', s.name + ': ' + (topics || detail) +
        (send ? ' (enviado à coordenação)' : '') + (sendParent ? ' (tópicos ao portal dos responsáveis)' : ''));
      await loadData(); renderSchool(); acompanhamentosModal(sid, cid);
      const seen = visibleFollowups(sid).some(f => f.id === rows[0].id);
      toast(!seen ? 'Salvo no banco, mas ainda não apareceu na sua lista: toque em Atualizar.'
        : removed.length ? 'Acompanhamento salvo. Para ativar tudo, rode o SQL atualizar-realtime.sql no Supabase.'
        : sendParent ? 'Acompanhamento salvo e tópicos adicionados ao portal dos responsáveis.'
        : send ? 'Acompanhamento salvo e enviado à coordenação.' : 'Acompanhamento salvo.');
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Salvar acompanhamento';
      toast('Não salvou: ' + dbErrorPT(e));
    }
  };
  document.querySelectorAll('[data-follow-send]').forEach(b => b.onclick = async () => {
    try {
      await sendFollowupToCoordination(b.dataset.followSend);
      await loadData(); renderSchool(); acompanhamentosModal(sid, cid);
      toast('Enviado para a coordenação.');
    } catch (e) { toast('Não enviou: ' + dbErrorPT(e)); }
  });
  document.querySelectorAll('[data-follow-parent]').forEach(b => b.onclick = async () => {
    if (!isAdmRole()) return toast('Só a coordenação/ADM adiciona ao portal dos responsáveis. Envie para a coordenação.');
    if (parentSentToday(sid)) return toast('Já foi adicionado um aviso ao portal dos responsáveis hoje para este aluno (limite 1/dia).');
    try {
      await patch('student_followups', '?id=eq.' + b.dataset.followParent,
        { sent_to_parent: true, sent_parent_at: new Date().toISOString(), parent_sent_date: todayISO() });
      await loadData(); renderSchool(); acompanhamentosModal(sid, cid);
      toast('Tópicos adicionados ao portal dos responsáveis (sem o detalhe escrito).');
    } catch (e) { toast('Não enviou: ' + dbErrorPT(e)); }
  });
  document.querySelectorAll('[data-follow-parent-remove]').forEach(b => b.onclick = async () => {
    if (!isAdmRole()) return toast('Só a coordenação/ADM retira do portal dos responsáveis.');
    try {
      await patch('student_followups', '?id=eq.' + b.dataset.followParentRemove,
        { sent_to_parent: false, sent_parent_at: null, parent_sent_date: null });
      await loadData(); renderSchool(); acompanhamentosModal(sid, cid);
      toast('Aviso retirado do portal dos responsáveis (o acompanhamento continua registrado).');
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('[data-follow-del]').forEach(b => b.onclick = async () => {
    try {
      await del('student_followups', '?id=eq.' + b.dataset.followDel);
      await loadData(); renderSchool(); acompanhamentosModal(sid, cid); toast('Acompanhamento excluído.');
    } catch (e) { toast(e.message); }
  });
}

// Dentro do aluno: ALERTA PEDAGÓGICO -> bilhete da coordenação
function alertaPedagogicoModal(sid, classId) {
  const s = studentById(sid); if (!s) return;
  const cid = classId || studentClass(sid).c?.id || ui.classId || null;
  const list = visibleAlerts(sid);
  modal(`<h3>⚠️ Alerta pedagógico — ${esc(s.name)}</h3>
    <p class="muted">Entra no <b>bilhete da coordenação</b>: o aluno precisa procurar o professor por
    pendências pedagógicas. Texto automático pronto para copiar ou enviar no WhatsApp do responsável.</p>
    ${acompMigrationWarn()}
    <h4>Novo alerta</h4>
    <div class="chips">${ALERT_TOPICS.map(i => `<button type="button" class="chip" data-palert="${esc(i)}">${esc(i)}</button>`).join('')}</div>
    <label>Detalhe (opcional)</label><input id="palertDetail" placeholder="Ex.: entregar o trabalho de História até sexta">
    <button id="palertSave">Adicionar ao bilhete da coordenação</button>
    <button class="secondary" id="palertBack">📋 Acompanhamentos deste aluno</button>
    <h4>Alertas deste aluno (${list.length})</h4>
    ${list.map(a => `<p>${a.status === 'aberta' ? '<span class="badge vermelha">ABERTA</span>' : '<span class="badge ok">Resolvida</span>'}
      ${fmtDate(a.date)} — ${esc(a.topics)}${a.detail ? ' · ' + esc(a.detail) : ''}
      <span class="muted">(prof. ${esc(a.teacher_name || '')}${a.status === 'resolvida' ? ' · resolvida por ' + esc(a.resolved_by || '') : ''})</span><br>
      <button class="secondary" data-palert-copy="${a.id}">Copiar bilhete</button>
      ${canWhatsAppFamilies() && digits(s.guardian_phone) ? `<a target="_blank" href="https://wa.me/55${digits(s.guardian_phone)}?text=${encodeURIComponent(msgAlertaPedagogico(s, a))}"><button class="secondary">WhatsApp</button></a>` : ''}
      ${a.status === 'aberta' && (a.teacher_id === profile?.id || isAdmRole())
        ? `<button class="secondary" data-palert-resolve="${a.id}">Marcar resolvida</button>` : ''}
      ${(a.teacher_id === profile?.id || isAdmRole())
        ? `<button class="secondary" data-palert-del="${a.id}">Excluir</button>` : ''}</p>`).join('')
      || '<p class="muted">Nenhum alerta pedagógico ainda.</p>'}`);
  document.querySelectorAll('[data-palert]').forEach(ch => ch.onclick = () => ch.classList.toggle('on'));
  $('#palertBack').onclick = () => acompanhamentosModal(sid, cid);
  $('#palertSave').onclick = async () => {
    const topics = [...document.querySelectorAll('[data-palert].on')].map(c => c.dataset.palert).join('; ');
    const detail = $('#palertDetail').value.trim();
    if (!topics && !detail) return toast('Clique em um tópico ou escreva o detalhe.');
    try {
      await insert('pedagogical_alerts', [{ student_id: sid, class_id: cid, teacher_id: profile.id,
        teacher_name: profile.name || profile.email, date: ui.date, topics, detail }]);
      await audit('Alerta pedagógico', s.name + ': ' + (topics || detail));
      await loadData(); renderSchool(); alertaPedagogicoModal(sid, cid);
      toast('Alerta adicionado ao bilhete da coordenação.');
    } catch (e) { toast('Não salvou: ' + e.message + ' Rode o SQL atualizar-acompanhamento.sql no Supabase.'); }
  };
  bindAlertButtons(document, () => alertaPedagogicoModal(sid, cid));
}
function bindAlertButtons(root, refresh) {
  root.querySelectorAll('[data-palert-copy]').forEach(b => b.onclick = () => {
    const a = (state.pedAlerts || []).find(x => x.id === +b.dataset.palertCopy);
    if (a) copyText(msgAlertaPedagogico(studentById(a.student_id), a));
  });
  root.querySelectorAll('[data-palert-resolve]').forEach(b => b.onclick = async () => {
    try {
      await patch('pedagogical_alerts', '?id=eq.' + b.dataset.palertResolve,
        { status: 'resolvida', resolved_by: profile.name || profile.email,
          resolved_at: new Date().toISOString() });
      await loadData(); renderSchool(); if (refresh) refresh(); toast('Alerta marcada como resolvida.');
    } catch (e) { toast(e.message); }
  });
  root.querySelectorAll('[data-palert-del]').forEach(b => b.onclick = async () => {
    try {
      await del('pedagogical_alerts', '?id=eq.' + b.dataset.palertDel);
      await loadData(); renderSchool(); if (refresh) refresh(); toast('Alerta excluída.');
    } catch (e) { toast(e.message); }
  });
}

/* ---------- Busca ativa: conversa + retorno do aluno ----------
   Conversa: falei com o aluno sobre as faltas e orientei sobre
   reprovação/frequência de 75%. Retorno: motivo da infrequência
   em tópicos + observação escrita SÓ da coordenação/ADM (o banco
   esconde do professor, do pai e da rede; compartilhar com o
   Conselho é toggle do coordenador, padrão não compartilhar).
   Professor registra e manda à coordenação. */
const BUSCA_TOPICS = ['Conversa sobre as faltas',
  'Orientação sobre reprovação / frequência mínima de 75%',
  'Combinados com o aluno', 'Retorno combinado (data combinada)',
  'Família acionada', 'Aluno se comprometeu a não faltar'];
const RETORNO_TOPICS = ['Problemas / conflitos familiares',
  'Emocional / depressão / distúrbios', 'Saúde', 'Falecimento',
  'Trabalhando', 'Outro'];
const activeSearchList = () => Array.isArray(state?.activeSearch) ? state.activeSearch : [];
const activeSearchOf = sid => activeSearchList()
  .filter(r => r.student_id === sid)
  .sort((a, b) => String(b.date).localeCompare(String(a.date)) ||
    String(b.created_at).localeCompare(String(a.created_at)));
const activeSearchSummary = sid => {
  if (!Array.isArray(state?.activeSearch))
    return 'Busca ativa ainda não ativada no banco (rodar atualizar-protecao-social.sql).';
  const list = activeSearchOf(sid);
  if (!list.length) return 'Sem registro de busca ativa ainda.';
  const last = list[0];
  return list.length + ' registro(s) de busca ativa · último: ' + fmtDate(last.date) +
    ' — ' + (last.kind === 'retorno' ? 'retorno do aluno' : 'conversa') +
    (last.topics ? ': ' + last.topics : '');
};
/* Alerta do painel: faltou >2 dias seguidos (sequência de chamadas
   com falta logo antes de hoje) E presente hoje, OU >6 faltas no mês. */
function absenceAlertRows() {
  const today = todayISO(), month = today.slice(0, 7);
  return state.students.filter(s => studentInUnit(s.id)).map(s => {
    const reg = studentClass(s.id).c;
    const att = state.attendance.filter(a => a.student_id === s.id &&
      (!reg || a.class_id === reg.id));
    const byDate = new Map();
    att.forEach(a => { if (a.status === 'falta' || !byDate.has(a.date)) byDate.set(a.date, a.status); });
    const presentToday = byDate.get(today) === 'presente';
    let streak = 0;
    const past = [...byDate.keys()].filter(d => d < today).sort().reverse();
    for (const d of past) { if (byDate.get(d) === 'falta') streak++; else break; }
    const monthAbs = att.filter(a => a.status === 'falta' && a.date.startsWith(month)).length;
    return { s, cls: reg, presentToday, streak, monthAbs };
  }).filter(r => r.streak >= 3 || (r.presentToday && r.streak > 2) || r.monthAbs > 6)
    .sort(byClassThenCall(r => r.s));
}
const activeSearchLine = r => {
  const canDetail = isAdmRole() || r.kind === 'conversa';
  return `${r.kind === 'retorno' ? '🗣 <b>Retorno do aluno</b>' : '🔎 <b>Conversa de busca ativa</b>'}
  ${fmtDate(r.date)} — ${esc(r.topics || '(sem tópico)')}
  ${canDetail && r.detail ? '<br>' + esc(r.detail) : ''}
  ${r.kind === 'retorno' && !isAdmRole() ? '<br><span class="muted">Observação escrita: só a coordenação/ADM vê.</span>' : ''}
  <span class="muted">(${esc(r.author_name || 'escola')}${r.sent_to_coordination ? ' · 📨 enviado à coordenação' : ''}${isAdmRole() ? (r.share_with_protection ? ' · 🛡 compartilhado com o Conselho' : ' · não compartilhado com o Conselho') : ''})</span>`;
};
function buscaAtivaModal(sid, classId) {
  const s = studentById(sid); if (!s) return;
  const cid = classId || studentClass(sid).c?.id || ui.classId || null;
  const list = activeSearchOf(sid);
  const chips = (attr, items) => `<div class="chips">${items.map(i =>
    `<button type="button" class="chip" data-${attr}="${esc(i)}">${esc(i)}</button>`).join('')}</div>`;
  modal(`<h3>🔎 Busca ativa — ${esc(s.name)}</h3>
    <p class="muted">Turma ${esc(classLabel(classById(cid) || studentClass(sid).c))} · ${freqLine(sid)}</p>
    ${Array.isArray(state.activeSearch) ? '' :
      '<p class="imp-alert"><b>Falta ativar no banco:</b> rode o SQL <b>atualizar-protecao-social.sql</b> (ou o CORRIGIR-portal-pais.sql) no Supabase.</p>'}
    <h4>Conversa com o aluno</h4>
    <p class="muted">Falei com o aluno sobre as faltas e orientei sobre reprovação / frequência mínima de 75%.</p>
    ${chips('busca', BUSCA_TOPICS)}
    <label>Detalhe da conversa (opcional)</label>
    <input id="buscaDetail" placeholder="Ex.: combinamos retorno na segunda, família avisada">
    <label class="checkline"><input type="checkbox" id="buscaSend" checked> Enviar para a coordenação</label>
    <button id="buscaSave">Salvar conversa</button>
    <h4>Retorno do aluno sobre a infrequência</h4>
    ${chips('retorno', RETORNO_TOPICS)}
    <label>Observação escrita ${isAdmRole() ? '(só coordenação/ADM vê; compartilhar com o Conselho é decisão sua, por registro)' : '(só a coordenação/ADM vê — nem você relê depois; quem decide compartilhar com o Conselho é o coordenador)'}</label>
    <textarea id="retornoDetail" placeholder="O que o aluno relatou…"></textarea>
    <label class="checkline"><input type="checkbox" id="retornoSend" checked> Enviar para a coordenação</label>
    <button id="retornoSave">Salvar retorno do aluno</button>
    <h4>Registros (${list.length})</h4>
    ${list.map(r => `<p>${activeSearchLine(r)}<br>
      ${!r.sent_to_coordination && (r.author_id === profile?.id || isAdmRole())
        ? `<button class="secondary" data-busca-send="${r.id}">📨 Enviar para a coordenação</button>` : ''}
      ${isAdmRole() ? `<button class="secondary" data-busca-share="${r.id}" data-on="${r.share_with_protection ? 1 : 0}">
        ${r.share_with_protection ? '🛡 Retirar do Conselho Tutelar' : '🛡 Aparecer para o Conselho Tutelar'}</button>
      <button class="secondary" data-busca-del="${r.id}">Excluir</button>` : ''}
    </p>`).join('') || '<p class="muted">Nenhum registro de busca ativa ainda.</p>'}`);
  document.querySelectorAll('[data-busca],[data-retorno]').forEach(ch =>
    ch.onclick = () => ch.classList.toggle('on'));
  const save = async kind => {
    const attr = kind === 'conversa' ? 'busca' : 'retorno';
    const topics = [...document.querySelectorAll(`[data-${attr}].on`)]
      .map(c => c.dataset[attr]).join('; ');
    const detail = (kind === 'conversa' ? $('#buscaDetail') : $('#retornoDetail')).value.trim();
    const send = (kind === 'conversa' ? $('#buscaSend') : $('#retornoSend')).checked;
    if (!topics && !detail) return toast('Clique em um tópico ou escreva a observação.');
    const row = { student_id: sid, class_id: cid, kind, date: ui.date, topics, detail,
      author_id: profile.id, author_name: profile.name || profile.email,
      sent_to_coordination: send, sent_at: send ? new Date().toISOString() : null,
      share_with_protection: false };
    try {
      // Professor não lê a tabela (observação é da coordenação):
      // grava sem retorno para o banco não barrar o RETURNING.
      if (isAdmRole()) await insert('active_search_records', [row]);
      else await insertMinimal('active_search_records', [row]);
      await audit(kind === 'conversa' ? 'Busca ativa (conversa)' : 'Busca ativa (retorno do aluno)',
        s.name + ': ' + (topics || '(observação)') + (send ? ' (enviado à coordenação)' : ''));
      await loadData(); renderSchool(); buscaAtivaModal(sid, cid);
      toast(kind === 'conversa' ? 'Conversa de busca ativa salva.' : 'Retorno do aluno salvo para a coordenação.');
    } catch (e) { toast('Não salvou: ' + e.message + ' Rode o SQL atualizar-protecao-social.sql no Supabase.'); }
  };
  $('#buscaSave').onclick = () => save('conversa');
  $('#retornoSave').onclick = () => save('retorno');
  document.querySelectorAll('[data-busca-send]').forEach(b => b.onclick = async () => {
    try {
      if (isAdmRole()) await patch('active_search_records', '?id=eq.' + b.dataset.buscaSend,
        { sent_to_coordination: true, sent_at: new Date().toISOString() });
      else await rpc('active_search_send_coordination', { p_id: +b.dataset.buscaSend });
      await loadData(); renderSchool(); buscaAtivaModal(sid, cid);
      toast('Enviado para a coordenação.');
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('[data-busca-share]').forEach(b => b.onclick = async () => {
    if (!isAdmRole()) return toast('Só a coordenação/ADM decide compartilhar com o Conselho.');
    const on = b.dataset.on !== '1';
    try {
      await patch('active_search_records', '?id=eq.' + b.dataset.buscaShare,
        { share_with_protection: on,
          shared_by_name: on ? (profile.name || profile.email) : '',
          shared_at: on ? new Date().toISOString() : null,
          updated_at: new Date().toISOString() });
      await loadData(); renderSchool(); buscaAtivaModal(sid, cid);
      toast(on ? 'Registro liberado para o Conselho Tutelar (portal da Proteção Social).'
               : 'Registro retirado do Conselho Tutelar.');
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('[data-busca-del]').forEach(b => b.onclick = async () => {
    if (!confirm('Excluir este registro de busca ativa?')) return;
    try {
      await del('active_search_records', '?id=eq.' + b.dataset.buscaDel);
      await loadData(); renderSchool(); buscaAtivaModal(sid, cid);
      toast('Registro excluído.');
    } catch (e) { toast(e.message); }
  });
}

/* Painel/hambúrguer: Acompanhamento do professor.
   Coordenação/ADM: professores > turmas > estudantes; nome em VERMELHO =
   tem acompanhamento enviado à coordenação (com contador); sem nada =
   em branco/sem destaque. Professor: os acompanhamentos e alertas dele. */
function viewAcompanhamento(el) {
  if (!Array.isArray(state.followups)) {
    el.innerHTML = `<div class="card"><h3>📋 Acompanhamento do professor</h3>${acompMigrationWarn()}
      <p class="muted">Depois de rodar o SQL, recarregue o app (botão atualizar no topo).</p></div>`;
    return;
  }
  const openAlerts = visibleAlerts(null).filter(a => a.status === 'aberta');
  const alertsCard = `<div class="card"><h3>⚠️ Bilhete da coordenação — alertas pedagógicos abertos (${openAlerts.length})</h3>
    ${openAlerts.map(a => { const s = studentById(a.student_id); if (!s) return '';
      return `<p><a href="#" data-acomp-student="${s.id}" class="name-alert">${esc(s.name)}</a>
        <span class="muted">turma ${esc(studentClass(s.id).c?.name || '—')} · procurar prof. ${esc(a.teacher_name || '')}</span><br>
        ${fmtDate(a.date)} — ${esc(a.topics)}${a.detail ? ' · ' + esc(a.detail) : ''}<br>
        <button class="secondary" data-palert-copy="${a.id}">Copiar bilhete</button>
        ${canWhatsAppFamilies() && digits(s.guardian_phone) ? `<a target="_blank" href="https://wa.me/55${digits(s.guardian_phone)}?text=${encodeURIComponent(msgAlertaPedagogico(s, a))}"><button class="secondary">WhatsApp</button></a>` : ''}
        <button class="secondary" data-palert-resolve="${a.id}">Marcar resolvida</button></p>`; }).join('')
      || '<p class="muted">Nenhum alerta pedagógico aberto. 🎉</p>'}
    </div>`;
  if (!isAdmRole()) {
    const mine = bySignal(state.followups);
    el.innerHTML = `${alertsCard}
    <div class="card"><h3>📋 Meus acompanhamentos (${mine.length})</h3>
      ${signalFilterHtml(state.followups)}
      <p class="muted">Registre clicando no nome do aluno na chamada e <b>envie para a coordenação</b>
      (bilhete/acompanhamento). Você vê só os seus registros — notificação/mediação, Conselho, Rede,
      alerta de faltas e contato com famílias são só da coordenação.</p>
      ${mine.map(f => { const s = studentById(f.student_id);
        return `<p><a href="#" data-acomp-student="${f.student_id}">${esc(s?.name || 'aluno')}</a> — ${followLine(f)}
        ${!f.sent_to_coordination ? `<button class="secondary" data-follow-send="${f.id}">📨 Enviar para a coordenação</button>` : ''}</p>`; }).join('')
        || '<p class="muted">Nenhum acompanhamento ainda.</p>'}
    </div>`;
  } else {
    const sentAll = state.followups.filter(f => f.sent_to_coordination);
    const sent = bySignal(sentAll);
    const teachers = new Map();
    (state.profiles || []).filter(p => p.role === 'professor')
      .forEach(p => teachers.set(p.id, { id: p.id, name: p.name || p.email }));
    sent.forEach(f => { if (!teachers.has(f.teacher_id))
      teachers.set(f.teacher_id, { id: f.teacher_id, name: f.teacher_name || 'Professor(a)' }); });
    const sentCount = (tid, sid) => sent.filter(f => f.teacher_id === tid && f.student_id === sid).length;
    el.innerHTML = `${alertsCard}
    <div class="card"><h3>📋 Acompanhamento do professor — coordenação</h3>
      <p class="muted">Abra o professor: aparecem <b>somente os alunos que ele encaminhou</b>
      para a coordenação (contador ao lado). Clique no nome para ver os acompanhamentos do aluno.</p>
      ${signalFilterHtml(sentAll)}
      ${[...teachers.values()].sort((a, b) => a.name.localeCompare(b.name)).map(t => {
        const tSent = sent.filter(f => f.teacher_id === t.id);
        const classIds = [...new Set([
          ...(state.teacherClasses || []).filter(tc => tc.profile_id === t.id).map(tc => tc.class_id),
          ...tSent.map(f => f.class_id).filter(Boolean),
        ])];
        const classes = sortClasses(classIds.map(classById).filter(c => c && c.year === ui.year))
          .filter(c => tSent.some(f => f.class_id === c.id ||
            classStudents(c.id).some(st => st.id === f.student_id)));
        return `<details class="acomp-teacher" ${tSent.length ? 'open' : ''}>
          <summary><b>${esc(t.name)}</b> <span class="muted">— ${tSent.length} acompanhamento(s) enviado(s)</span></summary>
          ${classes.map(c => `<details class="acomp-class" open>
            <summary>Turma <b>${esc(classLabel(c))}</b> <span class="muted">(${classStudents(c.id).filter(st => sentCount(t.id, st.id) > 0).length} aluno(s) encaminhado(s))</span></summary>
            <table><tr><th>Nº</th><th>Estudante</th><th>Enviados</th><th>Portal dos responsáveis</th></tr>
            ${classStudents(c.id).filter(st => sentCount(t.id, st.id) > 0).map(st => { const n = sentCount(t.id, st.id);
              const cand = sent.filter(f => f.teacher_id === t.id && f.student_id === st.id && f.topics && !f.sent_to_parent)
                .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
              const inPortal = state.followups.filter(f => f.student_id === st.id && f.sent_to_parent)
                .sort((a, b) => String(b.sent_parent_at || '').localeCompare(String(a.sent_parent_at || '')))[0];
              return `<tr><td>${st.call_number ?? ''}</td>
                <td><a href="#" data-acomp-student="${st.id}" class="${n ? 'name-alert' : ''}">${esc(st.name)}</a></td>
                <td>${n ? '<b class="name-alert">' + n + '</b>' : '<span class="muted">—</span>'}</td>
                <td>${inPortal ? '<span class="badge ok">no portal</span> <button class="secondary" data-tree-parent-remove="' + inPortal.id + '">Retirar do portal</button>'
                  : cand ? `<button class="secondary" data-tree-parent-add="${cand.id}" ${parentSentToday(st.id) ? 'disabled title="Já adicionado hoje (limite 1/dia)"' : ''}>👨‍👩‍👧 Adicionar ao portal dos responsáveis</button>`
                  : '<span class="muted">—</span>'}</td></tr>`; }).join('')
              || '<tr><td colspan="4">Sem alunos nesta turma.</td></tr>'}
            </table></details>`).join('')
            || '<p class="muted">Nenhum aluno encaminhado por este professor ainda.</p>'}
        </details>`; }).join('')
        || '<p class="muted">Nenhum professor cadastrado ainda.</p>'}
    </div>`;
  }
  el.querySelectorAll('[data-acomp-student]').forEach(a => a.onclick = e => {
    e.preventDefault(); acompanhamentosModal(+a.dataset.acompStudent);
  });
  el.querySelectorAll('[data-follow-send]').forEach(b => b.onclick = async () => {
    try {
      await sendFollowupToCoordination(b.dataset.followSend);
      await loadData(); renderSchool(); toast('Enviado para a coordenação.');
    } catch (e) { toast('Não enviou: ' + dbErrorPT(e)); }
  });
  el.querySelectorAll('[data-tree-parent-add]').forEach(b => b.onclick = async () => {
    if (!isAdmRole()) return toast('Só a coordenação/ADM adiciona ao portal dos responsáveis.');
    try {
      await patch('student_followups', '?id=eq.' + b.dataset.treeParentAdd,
        { sent_to_parent: true, sent_parent_at: new Date().toISOString(), parent_sent_date: todayISO() });
      await loadData(); renderSchool(); toast('Tópicos adicionados ao portal dos responsáveis.');
    } catch (e) { toast(e.message); }
  });
  el.querySelectorAll('[data-tree-parent-remove]').forEach(b => b.onclick = async () => {
    if (!isAdmRole()) return toast('Só a coordenação/ADM retira do portal dos responsáveis.');
    try {
      await patch('student_followups', '?id=eq.' + b.dataset.treeParentRemove,
        { sent_to_parent: false, sent_parent_at: null, parent_sent_date: null });
      await loadData(); renderSchool(); toast('Aviso retirado do portal dos responsáveis.');
    } catch (e) { toast(e.message); }
  });
  bindAlertButtons(el, null);
  bindSignalFilter(el);
}

/* ---------- Professores (controle, só coordenação/ADM) ---------- */
async function resetTeacherPassword(p) {
  if (!confirm('Gerar código para ' + (p.name || p.email) + ' redefinir a senha?\n\n' +
    'Sem e-mail: eu monto a mensagem pronta com o código e você manda no WhatsApp.')) return;
  try {
    const classIds = (state.teacherClasses || [])
      .filter(t => t.profile_id === p.id).map(t => t.class_id);
    await resetAccessByCode(p, classIds);
    toast('Código gerado e mensagem copiada — manda para a pessoa. 🎉');
    renderSchool();
  } catch (e) { toast('Não gerou: ' + e.message); }
}
async function viewProfessores(el) {
  if (!isAdmRole()) { el.innerHTML = '<div class="card">Professores é só para coordenação e ADM.</div>'; return; }
  el.innerHTML = '<div class="card">Carregando professores…</div>';
  let invites = [];
  try { invites = await rest('invited_users', '?select=*&order=created_at.desc'); } catch {}
  const yearClasses = sortClasses(state.classes.filter(c => c.year === ui.year && classInUnit(c)));
  const units = Array.isArray(state.units) ? state.units : null;
  const q = (ui.profSearch || '').toLowerCase();
  const people = (state.profiles || [])
    .filter(p => !q || (p.name + ' ' + p.email + ' ' + (p.subject || '')).toLowerCase().includes(q))
    .sort((a, b) => (a.role === 'professor' ? 0 : 1) - (b.role === 'professor' ? 0 : 1) ||
      String(a.name || a.email).localeCompare(String(b.name || b.email)));
  const pedOf = id => Array.isArray(state.pedagogicalFollowups)
    ? state.pedagogicalFollowups.filter(f => f.teacher_id === id).length : 0;
  el.innerHTML = `<div class="card" id="professores"><h3>👩‍🏫 Professores — controle (${people.filter(p => p.role === 'professor').length} professor(es))</h3>
    <p class="muted">Controle igual ao dos alunos: clique, edite <b>nome e disciplina</b>, papel (coordenação muda qualquer um, menos o ADM),
    unidade, turmas liberadas e redefina a senha. Acesso: coordenação e ADM.
    Convidar gente nova continua em <b>Usuários e ajustes</b> (código de acesso gerado na plataforma, sem e-mail).</p>
    <label>Buscar professor <input id="profSearch" value="${esc(ui.profSearch || '')}" placeholder="Nome, e-mail ou disciplina"></label>
    ${people.map(p => `<details class="acomp-teacher" ${p.role === 'professor' ? 'open' : ''}>
      <summary><b>${esc(p.name || '(sem nome)')}</b>
        <span class="badge info">${roleLabel(p.role)}</span>
        ${p.subject ? '<span class="badge ok">' + esc(p.subject) + '</span>' : ''}
        <span class="muted">${esc(p.email)}${unitById(p.unit_id) ? ' · 🏫 ' + esc(unitById(p.unit_id).name) : ''}
        · ${(state.teacherClasses || []).filter(t => t.profile_id === p.id).length} turma(s) liberada(s)
        ${p.role === 'professor' ? '· ' + pedOf(p.id) + ' acompanhamento(s) pedagógico(s)' : ''}
        ${p.must_change_password ? '· ⏳ troca de senha pendente' : ''}</span></summary>
      <div class="row">
        <label>Nome <input data-prof-name="${p.id}" value="${esc(p.name || '')}" placeholder="Nome completo"></label>
        <label>Disciplina <input data-prof-subject="${p.id}" value="${esc(p.subject || '')}" placeholder="Ex.: Matemática"></label>
      </div>
      <div class="row">
        ${(isSuperAdm() || p.role !== 'adm')
          ? `<label>Papel <select data-prof-role="${p.id}" ${p.id === profile.id && !isSuperAdm() ? 'disabled title="Você não muda o próprio papel"' : ''}>
              <option value="professor" ${p.role === 'professor' ? 'selected' : ''}>Professor(a)</option>
              <option value="protecao" ${p.role === 'protecao' ? 'selected' : ''}>Proteção Social</option>
              <option value="secretaria" ${p.role === 'secretaria' ? 'selected' : ''}>Secretaria</option>
              <option value="coordenacao" ${p.role === 'coordenacao' ? 'selected' : ''}>Coordenação</option><option value="gestor" ${p.role === 'gestor' ? 'selected' : ''}>Gestor(a)</option><option value="coordenador_turno" ${p.role === 'coordenador_turno' ? 'selected' : ''}>Coordenador(a) de turno</option>
              ${isSuperAdm() ? `<option value="adm" ${p.role === 'adm' ? 'selected' : ''}>ADM</option>` : ''}</select></label>`
          : `<label>Papel <input value="ADM 🔒 só o ADM altera" disabled></label>`}
        ${units ? ((isSuperAdm() || p.role !== 'adm')
          ? `<label>Unidade <select data-prof-unit="${p.id}">${unitOptions(p.unit_id, 'Sem unidade')}</select></label>`
          : `<label>Unidade <input value="${esc(unitById(p.unit_id)?.name || 'Unidade principal')}" disabled></label>`) : ''}
      </div>
      ${(isSuperAdm() || p.role !== 'adm')
        ? `<button data-prof-save="${p.id}">Salvar nome e disciplina</button>
      <button class="secondary" data-prof-reset="${p.id}">🔑 Gerar código p/ redefinir senha</button>`
        : '<p class="muted">🔒 Perfil do ADM: só o próprio ADM altera nome, papel, unidade ou senha.</p>'}
      ${p.role === 'professor'
        ? `<button class="secondary" data-prof-ped="${p.id}">🧭 Acompanhamento pedagógico (${pedOf(p.id)})</button>
           <button class="secondary" data-prof-notice="${p.id}">📣 Enviar recado</button>` : ''}
      ${(isSuperAdm() || p.role !== 'adm')
        ? `<p class="muted" style="margin:.6rem 0 .2rem">Turmas liberadas em ${ui.year}:</p>
           <div>${yearClasses.map(c => `<label class="checkline"><input type="checkbox" data-prof-tc="${p.id}:${c.id}"
             ${(state.teacherClasses || []).some(t => t.profile_id === p.id && t.class_id === c.id) ? 'checked' : ''}> Turma ${esc(classLabel(c))}</label>`).join('')
             || '<span class="muted">Nenhuma turma neste ano.</span>'}</div>`
        : '<p class="muted">Acesso amplo (todas as turmas).</p>'}
    </details>`).join('') || '<p class="muted">Nenhum usuário encontrado.</p>'}
    ${invites.length ? `<h4>Convites pendentes (${invites.length})</h4>
      ${invites.map(i => `<p><b>${esc(i.name || '(sem nome)')}</b> — ${esc(i.email)} · ${roleLabel(i.role)}
        ${i.subject ? '· ' + esc(i.subject) : ''} <span class="muted">(ainda não entrou${i.access_code ? '; código ' + esc(i.access_code) : ''})</span></p>`).join('')}` : ''}
  </div>`;
  const search = $('#profSearch');
  search.oninput = () => { ui.profSearch = search.value;
    clearTimeout(window.__profSearchTimer);
    window.__profSearchTimer = setTimeout(() => { renderSchool();
      const s2 = $('#profSearch'); if (s2) { s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); } }, 350); };
  el.querySelectorAll('[data-prof-save]').forEach(b => b.onclick = async () => {
    const id = b.dataset.profSave;
    const name = el.querySelector(`[data-prof-name="${id}"]`).value.trim();
    const subject = el.querySelector(`[data-prof-subject="${id}"]`).value.trim();
    try {
      try { await patch('profiles', '?id=eq.' + id, { name, subject }); }
      catch (e) {
        if (!/subject|column|schema/i.test(e.message)) throw e;
        await patch('profiles', '?id=eq.' + id, { name });
        toast('Nome salvo. Para salvar a disciplina, rode o SQL atualizar-2026-12-27.sql no Supabase.');
        await loadData(); renderSchool(); return;
      }
      await audit('Editou professor', name + (subject ? ' · ' + subject : ''));
      await loadData(); renderSchool(); toast('Professor atualizado. 👩‍🏫');
    } catch (e) { toast(e.message); }
  });
  el.querySelectorAll('[data-prof-role]').forEach(sel => sel.onchange = async () => {
    try { await patch('profiles', '?id=eq.' + sel.dataset.profRole, { role: sel.value });
      await audit('Mudou papel', sel.dataset.profRole + ' -> ' + roleLabel(sel.value));
      await loadData(); renderSchool(); toast('Papel atualizado.'); }
    catch (e) { toast(e.message); renderSchool(); }
  });
  el.querySelectorAll('[data-prof-unit]').forEach(sel => sel.onchange = async () => {
    try { await patch('profiles', '?id=eq.' + sel.dataset.profUnit,
        { unit_id: sel.value ? +sel.value : null });
      await loadData(); renderSchool(); toast('Unidade do professor atualizada.'); }
    catch (e) { toast(e.message); renderSchool(); }
  });
  el.querySelectorAll('[data-prof-tc]').forEach(cb => cb.onchange = async () => {
    const [pid, cid] = cb.dataset.profTc.split(':');
    try {
      if (cb.checked) await insert('teacher_classes', [{ profile_id: pid, class_id: +cid }]);
      else await del('teacher_classes', `?profile_id=eq.${pid}&class_id=eq.${cid}`);
      toast('Turmas liberadas atualizadas.');
    } catch (e) { toast(e.message); renderSchool(); }
  });
  el.querySelectorAll('[data-prof-reset]').forEach(b => b.onclick = () =>
    resetTeacherPassword(people.find(x => x.id === b.dataset.profReset)));
  el.querySelectorAll('[data-prof-ped]').forEach(b => b.onclick = () => {
    ui.pedTeacherId = b.dataset.profPed; ui.pedTab = 'acomp'; ui.view = 'pedagogico'; renderSchool(); });
  el.querySelectorAll('[data-prof-notice]').forEach(b => b.onclick = () => {
    ui.pedTeacherId = b.dataset.profNotice; ui.pedTab = 'recados'; ui.view = 'pedagogico'; renderSchool(); });
}

/* ---------- Acompanhamento pedagógico (coordenação/ADM) ---------- */
const PED_TOPIC_GROUPS = [
  ['Orientação', ['Prazos', 'Provas', 'Convivência social / conflitos com colegas', 'Gestão de sala']],
  ['Pontos de reflexão para melhorar', ['Ética', 'Planejamento', 'Gerenciamento de sala', 'Comunicação', 'Participação em eventos']],
  ['Registro', ['Pontos de atenção', 'Pontos positivos', 'Acordos',
    'Notas de alunos', 'Recuperação', 'Material', 'Diário']],
];
const PED_SECTIONS = [
  ['reflexao', 'Pontos de reflexão para melhorar (ética, planejamento, gerenciamento de sala, comunicação, participação em eventos)'],
  ['atencao', 'Pontos de atenção'],
  ['positivos', 'Pontos positivos'],
  ['acordos', 'Acordos'],
  ['notas', 'Notas de alunos, recuperação, material, planejamento, diário'],
];
const PED_POSTURES = ['Compreensivo', 'Aberto a mudanças', 'Resistente',
  'Resiliente', 'Concordou parcialmente', 'Não concordou',
  'Postura agressiva', 'Postura antiética', 'Foi irônico'];
const PED_ACTION_LABEL = { advertencia: '🔴 Notificação',
  intervencao: '🟡 Intervenção', mediacao: '🔵 Mediação' };
const PED_MEDIATION_OPTIONS = ['Metodologias ativas', 'Atenção individualizada',
  'Recuperação contínua', 'Projetos', 'Aulas expositivas'];
const PED_EVAL_ITEMS = [
  ['prestativo', 'Prestativo / colaborativo'], ['mediador', 'Mediador'],
  ['entrega', 'Entrega sem atrasos'], ['pontual', 'Pontual'],
  ['equipe', 'Trabalho em equipe'], ['projetos', 'Projetos / inovação'],
  ['convivencia', 'Convivência']];
function pedEvalEntries(f) {
  const ev = (f && f.evaluation && typeof f.evaluation === 'object') ? f.evaluation : {};
  return PED_EVAL_ITEMS.filter(([k]) => ev[k] !== undefined && ev[k] !== '' && ev[k] !== null)
    .map(([k, label]) => [label, ev[k]]);
}
function pedPublicHtml(f) {
  // Parte pública = semelhante à impressão: seções completas,
  // combinados de mediação e avaliação 0-5 SÓ se liberada.
  // Nunca: postura, detalhe, observações da coordenação.
  return PED_SECTIONS.filter(([k]) => f.sections?.[k])
      .map(([k, label]) => `<br><b>${esc(label.split(' (')[0])}:</b> ${esc(f.sections[k])}`).join('')
    + (f.mediation_options ? `<br><b>Combinados (mediação):</b> ${esc(f.mediation_options)}` : '')
    + ((f.evaluation_visible && pedEvalEntries(f).length)
      ? '<br><b>Avaliação (0 a 5):</b> ' +
        pedEvalEntries(f).map(([l, v]) => esc(l) + ': <b>' + esc(v) + '/5</b>').join(' · ') : '')
    + (f.teacher_comment ? `<br><b>💬 Devolutiva do professor:</b> ${esc(f.teacher_comment)}` +
        (f.teacher_comment_at ? ' <span class="muted">(' + fmtDateTime(f.teacher_comment_at) + ')</span>' : '') : '');
}
function pedPublicText(f) {
  const lines = PED_SECTIONS.filter(([k]) => f.sections?.[k])
    .map(([k, label]) => label.split(' (')[0] + ': ' + f.sections[k]);
  if (f.mediation_options) lines.push('Combinados (mediação): ' + f.mediation_options);
  if (f.evaluation_visible && pedEvalEntries(f).length)
    lines.push('Avaliação (0 a 5): ' +
      pedEvalEntries(f).map(([l, v]) => l + ': ' + v + '/5').join(' · '));
  return lines.join('\n');
}
const pedMigrationWarn = () => '<p class="imp-alert"><b>Falta ativar no banco:</b> rode o SQL ' +
  '<b>atualizar-2026-12-27.sql</b> (ou o CORRIGIR-portal-pais.sql inteiro) no Supabase → Correr, e atualize a página.</p>';
function printPedagogical(list, title, mode) {
  // mode 'professor': SEM postura, detalhe, observações da
  // coordenação e avaliação oculta. 'coordenacao': completo.
  const forTeacher = mode === 'professor';
  const win = window.open('', '_blank');
  if (!win) return toast('O navegador bloqueou a janela de impressão.');
  win.document.write(`<html><head><title>${esc(title)}</title>
    <style>body{font-family:Arial,sans-serif;margin:32px;color:#17302a} h1{font-size:20px} h2{font-size:16px;margin:18px 0 4px}
    p{margin:4px 0} .muted{color:#555}</style></head><body>
    ${printBrandHeader(title + (forTeacher ? ' — via do professor' : ' — via da coordenação'))}
    ${list.map(f => `<h2>${esc(f.teacher_name || 'Professor(a)')} — ${fmtDate(f.date)} (${esc(f.signal || 'azul')})</h2>
      ${f.sent_to_teacher ? '<p><b>Notificação ao professor</b>' +
        (f.teacher_ack_at ? ' — ciente em ' + fmtDateTime(f.teacher_ack_at) : ' — aguardando ciência') + '</p>' : ''}
      ${f.topics ? '<p><b>Tópicos:</b> ' + esc(f.topics) + '</p>' : ''}
      ${PED_SECTIONS.filter(([k]) => f.sections?.[k])
        .map(([k, label]) => `<p><b>${esc(label.split(' (')[0])}:</b> ${esc(f.sections[k])}</p>`).join('')}
      ${f.mediation_options ? '<p><b>Combinados (mediação):</b> ' + esc(f.mediation_options) + '</p>' : ''}
      ${f.action_type ? '<p><b>Ação:</b> ' + esc(PED_ACTION_LABEL[f.action_type] || f.action_type) + '</p>' : ''}
      ${(!forTeacher || f.evaluation_visible) && pedEvalEntries(f).length
        ? '<p><b>Avaliação (0 a 5)' + (forTeacher ? '' : (f.evaluation_visible ? ' — visível ao professor' : ' — oculta do professor')) + ':</b> ' +
          pedEvalEntries(f).map(([l, v]) => esc(l) + ': <b>' + esc(v) + '/5</b>').join(' · ') + '</p>' : ''}
      ${f.compliance ? '<p><b>Cumprimento:</b> ' +
        esc({ cumpriu: '✅ Cumpriu', parcialmente: '🟡 Parcialmente', nao_atendido: '🔴 Não atendido' }[f.compliance] || f.compliance) + '</p>' : ''}
      ${f.teacher_comment ? '<p><b>Devolutiva do professor:</b> ' + esc(f.teacher_comment) +
        (f.teacher_comment_at ? ' (' + fmtDateTime(f.teacher_comment_at) + ')' : '') + '</p>' : ''}
      ${forTeacher ? '' : `
      ${f.posture ? '<p><b>Postura:</b> ' + esc(f.posture) + '</p>' : ''}
      ${f.detail ? '<p><b>Detalhe:</b> ' + esc(f.detail) + '</p>' : ''}
      ${f.coordination_notes ? '<p><b>🔒 Observações da coordenação (professor não tem acesso):</b> ' + esc(f.coordination_notes) + '</p>' : ''}`}
      <p class="muted">Registrado por ${esc(f.author_name || 'coordenação')}</p>`).join('')
      || '<p>Nenhum acompanhamento.</p>'}
    <script>window.onload=()=>window.print()<\/script></body></html>`);
  win.document.close();
}
function viewPedagogico(el) {
  if (!isAdmRole()) { el.innerHTML = '<div class="card">Acompanhamento pedagógico é só para coordenação e ADM.</div>'; return; }
  const teachers = (state.profiles || []).filter(p => p.role === 'professor')
    .sort((a, b) => String(a.name || a.email).localeCompare(String(b.name || b.email)));
  const pendingCN = classNoticesPending().length;
  const tabs = `<div class="tabs">
    <button data-ped-tab="acomp" class="${ui.pedTab === 'acomp' ? 'active' : ''}">🧭 Acompanhamentos</button>
    <button data-ped-tab="recados" class="${ui.pedTab === 'recados' ? 'active' : ''}">📣 Recados aos professores</button>
    <button data-ped-tab="recadosturma" class="${ui.pedTab === 'recadosturma' ? 'active' : ''}">📝 Recados para a turma${pendingCN ? ' 🔴 ' + pendingCN : ''}</button>
  </div>`;
  if (ui.pedTab === 'recados') { viewTeacherNoticesAdmin(el, tabs, teachers); return; }
  if (ui.pedTab === 'recadosturma') { viewClassNoticesApproval(el, tabs); return; }
  if (!Array.isArray(state.pedagogicalFollowups)) {
    el.innerHTML = `<div class="card"><h3>🧭 Acompanhamento pedagógico</h3>${tabs}${pedMigrationWarn()}</div>`;
    bindPedTabs(el); return;
  }
  const list = state.pedagogicalFollowups;
  const selTeacher = teachers.find(t => t.id === ui.pedTeacherId) || teachers[0];
  if (selTeacher) ui.pedTeacherId = selTeacher.id;
  const topics = new Set(ui.pedTopics || []);
  el.innerHTML = `<div class="card" id="pedagogico"><h3>🧭 Acompanhamento pedagógico (${list.length})</h3>
    ${tabs}
    <p class="muted">Orientação da coordenação/ADM por professor. Fica salvo aqui, com contagem no Painel,
    e dá para imprimir (<b>via do professor</b> sem a parte interna, <b>via da coordenação</b> completa).
    O professor <b>não</b> vê postura, detalhe nem observações da coordenação;
    ao <b>enviar a notificação</b>, sobe para ele a devolutiva completa da parte pública
    (seções e combinados, como na impressão) e a <b>ciência é registrada automaticamente</b>
    quando ele entrar no app. Ele pode responder com um comentário de devolutiva.</p>
    <div class="card"><h4>📨 Encaminhamentos dos professores à coordenação</h4>
    <p class="muted">Quantas vezes cada professor encaminhou aluno para a coordenação
    (botão <b>Encaminhar para a coordenação</b> ao abrir o aluno / acompanhamento enviado).</p>
    ${teachers.map(t => { const n = (Array.isArray(state.followups) ? state.followups : [])
        .filter(f => f.teacher_id === t.id && f.sent_to_coordination).length;
      return `<p><b>${esc(t.name || t.email)}</b> — <b>${n}</b> encaminhamento(s) à coordenação</p>`; }).join('')
      || '<p class="muted">Nenhum professor cadastrado.</p>'}</div>
    <div class="row">
      <label style="flex:2">Professor
        <select id="pedTeacher">${teachers.map(t =>
          `<option value="${t.id}" ${selTeacher?.id === t.id ? 'selected' : ''}>${esc(t.name || t.email)}${t.subject ? ' · ' + esc(t.subject) : ''} (${list.filter(f => f.teacher_id === t.id).length})</option>`).join('')
          || '<option value="">Nenhum professor cadastrado</option>'}</select></label>
      <label>Data <input type="date" id="pedDate" value="${todayISO()}"></label>
    </div>
    ${PED_TOPIC_GROUPS.map(([group, items]) => `<p class="occ-cat">${esc(group)}</p>
      <div class="chips">${items.map(t =>
        `<button type="button" class="chip ${topics.has(t) ? 'on' : ''}" data-ped-topic="${esc(t)}">${esc(t)}</button>`).join('')}</div>`).join('')}
    <label>Tipo de ação</label>
    <div class="chips">
      <button type="button" class="chip ped-action ped-action-advertencia ${ui.pedAction === 'advertencia' ? 'on' : ''}" data-ped-action="advertencia">🔴 Notificação</button>
      <button type="button" class="chip ped-action ped-action-intervencao ${ui.pedAction === 'intervencao' ? 'on' : ''}" data-ped-action="intervencao">🟡 Intervenção</button>
      <button type="button" class="chip ped-action ped-action-mediacao ${ui.pedAction === 'mediacao' ? 'on' : ''}" data-ped-action="mediacao">🔵 Mediação</button>
    </div>
    ${PED_SECTIONS.map(([k, label]) =>
      `<label>${esc(label)} <textarea id="ped-sec-${k}" rows="2"></textarea></label>`).join('')}
    <label>Combinados — opções de mediação</label>
    <div class="chips">${PED_MEDIATION_OPTIONS.map(t =>
      `<button type="button" class="chip ${(ui.pedMediation || []).includes(t) ? 'on' : ''}" data-ped-mediation="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <div class="imp-alert"><b>🔒 Daqui para baixo é exclusivo da coordenação</b>
    <span class="badge vermelha">o professor NÃO vê</span>
    <p class="muted" style="margin:.3rem 0 0">Postura, observação escrita, observações da
    coordenação e sinalização ficam só no perfil do professor para a coordenação/ADM.
    Para o professor só sobe o que você enviar de propósito (notificação/mediação = só tópicos).</p>
    <label>Postura do professor na conversa</label>
    <div class="chips">${PED_POSTURES.map(t =>
      `<button type="button" class="chip ${(ui.pedPosture || []).includes(t) ? 'on' : ''}" data-ped-posture="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <label>Observação escrita <textarea id="pedDetail" rows="2"></textarea></label>
    <div class="imp-alert"><label>🔒 Observações da coordenação
      <span class="badge vermelha">o professor NÃO tem acesso</span>
      <textarea id="pedCoordNotes" rows="2"
        placeholder="Registro interno da coordenação/ADM — nunca sobe para o professor"></textarea></label></div>
    ${signalSelectHtml('pedSignal', ui.pedSignal)}
    <p class="muted">${SIGNAL_LEGEND}</p>
    <label>⭐ Avaliação (0 a 5)</label>
    <div class="row">${PED_EVAL_ITEMS.map(([k, label]) =>
      `<label style="flex:1 1 30%">${esc(label)}
        <select id="ped-eval-${k}"><option value="">—</option>
        ${[0,1,2,3,4,5].map(v => `<option value="${v}">${v}</option>`).join('')}</select></label>`).join('')}</div>
    <label class="checkline"><input type="checkbox" id="pedEvalVisible">
      Mostrar a avaliação 0 a 5 para o professor (desmarcado = só coordenação)</label></div>
    <label class="checkline"><input type="checkbox" id="pedSendTeacher">
      📨 <b>Enviar notificação ao professor</b> (devolutiva completa da parte pública; ciência automática ao entrar)</label>
    <button id="pedSave" ${selTeacher ? '' : 'disabled'}>Salvar acompanhamento pedagógico</button>
    <button class="secondary" id="pedPrintAllTeacher">🖨 Imprimir professor — todos (${list.length})</button>
    <button class="secondary" id="pedPrintAllCoord">🖨 Imprimir coordenação — todos (${list.length})</button>
    ${selTeacher ? `<button class="secondary" id="pedPrintTeacherProf">🖨 Imprimir professor — ${esc(selTeacher.name || selTeacher.email)}</button>
    <button class="secondary" id="pedPrintTeacherCoord">🖨 Imprimir coordenação — ${esc(selTeacher.name || selTeacher.email)}</button>` : ''}
  </div>
  <div class="card"><h3>Registros salvos por professor</h3>
    ${signalFilterHtml(list)}
    ${teachers.map(t => { const mine = list.filter(f => f.teacher_id === t.id);
      return `<details class="acomp-teacher" ${mine.length ? 'open' : ''}>
        <summary><b>${esc(t.name || t.email)}</b>${t.subject ? ' · ' + esc(t.subject) : ''}
          <span class="muted">— ${mine.length} acompanhamento(s)</span></summary>
        ${bySignal(mine).map(f => `<div class="rede-update">${signalBadge(f.signal)} <b>${fmtDate(f.date)}</b>
          ${f.action_type ? ' <span class="badge info">' + esc(PED_ACTION_LABEL[f.action_type] || f.action_type) + '</span>' : ''}
          ${f.topics ? ' · ' + esc(f.topics) : ''}
          ${f.posture ? '<br><b>Postura:</b> ' + esc(f.posture) : ''}
          ${f.coordination_notes ? '<br><span class="badge vermelha">🔒 obs. coordenação (professor não vê)</span> ' + esc(f.coordination_notes) : ''}
          ${PED_SECTIONS.filter(([k]) => f.sections?.[k])
            .map(([k, label]) => `<br><b>${esc(label.split(' (')[0])}:</b> ${esc(f.sections[k])}`).join('')}
          ${f.mediation_options ? '<br><b>Combinados (mediação):</b> ' + esc(f.mediation_options) : ''}
          ${pedEvalEntries(f).length ? '<br><b>⭐ Avaliação (0 a 5)</b> ' +
            (f.evaluation_visible ? '<span class="badge ok">visível ao professor</span>'
                                  : '<span class="badge vermelha">oculta do professor</span>') + ': ' +
            pedEvalEntries(f).map(([l, v]) => esc(l) + ': <b>' + esc(v) + '/5</b>').join(' · ') : ''}
          ${f.teacher_comment ? '<br><b>💬 Devolutiva do professor:</b> ' + esc(f.teacher_comment) +
            (f.teacher_comment_at ? ' <span class="muted">(' + fmtDateTime(f.teacher_comment_at) + ')</span>' : '') : ''}
          ${f.detail ? '<br>' + esc(f.detail) : ''}
          <br><span class="muted">por ${esc(f.author_name || 'coordenação')}${f.sent_to_teacher
            ? ' · 🔔 notificação enviada ao professor' +
              (f.sent_teacher_at ? ' em ' + fmtDateTime(f.sent_teacher_at) : '') +
              (f.teacher_ack_at
                ? ' · ✅ <b>ciente</b> por ' + esc(f.teacher_name || 'professor') + ' em ' + fmtDateTime(f.teacher_ack_at)
                : ' · ⏳ aguardando o professor entrar (ciência automática)')
            : ''}</span>
          ${f.sent_to_teacher
            ? `<button class="secondary" data-ped-unsend="${f.id}">Retirar notificação do professor</button>`
            : `<button class="secondary" data-ped-send="${f.id}">📨 Enviar notificação ao professor</button>`}
          <br><b>Cumprimento:</b>
          ${f.compliance ? '<span class="badge ' +
              (f.compliance === 'cumpriu' ? 'ok' : f.compliance === 'parcialmente' ? 'amarela' : 'vermelha') +
              '">' + esc({ cumpriu: '✅ Cumpriu', parcialmente: '🟡 Parcialmente',
                           nao_atendido: '🔴 Não atendido' }[f.compliance] || f.compliance) + '</span>' +
              (f.compliance_at ? ' <span class="muted">em ' + fmtDateTime(f.compliance_at) + '</span>' : '') +
              (f.compliance_sent ? ' <span class="badge info">enviado ao professor</span>'
                                 : ' <span class="muted">(só no perfil — professor não viu)</span>')
            : '<span class="muted">ainda não avaliado</span>'}
          <button class="secondary" data-ped-comp="${f.id}:cumpriu">✅ Cumpriu</button>
          <button class="secondary" data-ped-comp="${f.id}:parcialmente">🟡 Parcialmente</button>
          <button class="secondary" data-ped-comp="${f.id}:nao_atendido">🔴 Não atendido</button>
          ${f.compliance && !f.compliance_sent
            ? `<button class="secondary" data-ped-comp-send="${f.id}">📨 Enviar cumprimento ao professor</button>` : ''}
          <button class="secondary" data-ped-print-prof="${f.id}">🖨 Imprimir professor</button>
          <button class="secondary" data-ped-print-coord="${f.id}">🖨 Imprimir coordenação</button>
          <button class="secondary" data-ped-del="${f.id}">Excluir</button></div>`).join('')
          || '<p class="muted">Nenhum acompanhamento ainda.</p>'}
      </details>`; }).join('') || '<p class="muted">Nenhum professor cadastrado ainda.</p>'}
    ${list.filter(f => !teachers.some(t => t.id === f.teacher_id)).length
      ? '<p class="muted">Há registros de professores que não estão mais na lista.</p>' : ''}
  </div>`;
  bindPedTabs(el);
  const pt = $('#pedTeacher');
  if (pt) pt.onchange = e => { ui.pedTeacherId = e.target.value; renderSchool(); };
  el.querySelectorAll('[data-ped-action]').forEach(b => b.onclick = () => {
    ui.pedAction = ui.pedAction === b.dataset.pedAction ? '' : b.dataset.pedAction;
    el.querySelectorAll('[data-ped-action]').forEach(x =>
      x.classList.toggle('on', x.dataset.pedAction === ui.pedAction));
    const sendBox = $('#pedSendTeacher');
    if (sendBox && ui.pedAction === 'advertencia') sendBox.checked = true;
  });
  el.querySelectorAll('[data-ped-posture]').forEach(b => b.onclick = () => {
    const t = b.dataset.pedPosture;
    ui.pedPosture = (ui.pedPosture || []).includes(t)
      ? ui.pedPosture.filter(x => x !== t) : [...(ui.pedPosture || []), t];
    b.classList.toggle('on');
  });
  el.querySelectorAll('[data-ped-mediation]').forEach(b => b.onclick = () => {
    const t = b.dataset.pedMediation;
    ui.pedMediation = (ui.pedMediation || []).includes(t)
      ? ui.pedMediation.filter(x => x !== t) : [...(ui.pedMediation || []), t];
    b.classList.toggle('on');
  });
  el.querySelectorAll('[data-ped-topic]').forEach(b => b.onclick = () => {
    const t = b.dataset.pedTopic;
    ui.pedTopics = topics.has(t) ? [...topics].filter(x => x !== t) : [...topics, t];
    b.classList.toggle('on');
  });
  const save = $('#pedSave');
  if (save) save.onclick = async () => {
    const sections = {};
    PED_SECTIONS.forEach(([k]) => { const v = $('#ped-sec-' + k).value.trim(); if (v) sections[k] = v; });
    const detail = $('#pedDetail').value.trim();
    const coordNotes = $('#pedCoordNotes')?.value.trim() || '';
    const evaluation = {};
    PED_EVAL_ITEMS.forEach(([k]) => { const v = $('#ped-eval-' + k)?.value;
      if (v !== '' && v !== undefined) evaluation[k] = +v; });
    if (!ui.pedTopics?.length && !Object.keys(sections).length && !detail &&
        !coordNotes && !ui.pedAction && !(ui.pedPosture || []).length &&
        !(ui.pedMediation || []).length && !Object.keys(evaluation).length)
      return toast('Marque um tópico/ação/postura/combinado, avalie ou escreva alguma seção antes de salvar.');
    try {
      save.disabled = true;
      const sendTeacher = !!$('#pedSendTeacher')?.checked;
      if (sendTeacher && !ui.pedTopics?.length && !Object.keys(sections).length &&
          !(ui.pedMediation || []).length) {
        save.disabled = false;
        return toast('Para enviar a notificação, marque um tópico, escreva uma seção ou um combinado.');
      }
      const pedRow = {
        teacher_id: selTeacher.id, teacher_name: selTeacher.name || selTeacher.email,
        date: $('#pedDate').value || todayISO(),
        topics: (ui.pedTopics || []).join(', '), sections, detail,
        action_type: ui.pedAction || '',
        posture: (ui.pedPosture || []).join('; '),
        coordination_notes: coordNotes,
        mediation_options: (ui.pedMediation || []).join(', '),
        evaluation, evaluation_visible: !!$('#pedEvalVisible')?.checked,
        signal: $('#pedSignal')?.value || 'azul',
        sent_to_teacher: sendTeacher,
        sent_teacher_at: sendTeacher ? new Date().toISOString() : null,
        teacher_ack_at: null,
        author_id: profile.id, author_name: profile.name || profile.email };
      const { rows: _pr, removed: pedRemoved } = await insertAdaptive(
        'pedagogical_followups', pedRow,
        ['signal', 'sent_to_teacher', 'sent_teacher_at', 'teacher_ack_at',
         'action_type', 'posture', 'coordination_notes',
         'mediation_options', 'evaluation', 'evaluation_visible']);
      if (pedRemoved.length)
        toast('Salvo sem ' + pedRemoved.join(', ') +
          ': rode o SQL atualizar-2026-12-27g.sql para ativar tudo.');
      ui.pedTopics = []; ui.pedAction = ''; ui.pedPosture = []; ui.pedMediation = [];
      await audit('Acompanhamento pedagógico', selTeacher.name || selTeacher.email);
      await loadData(); renderSchool();
      toast(sendTeacher
        ? 'Salvo e notificação enviada ao professor (ciência automática ao entrar). 🔔'
        : 'Acompanhamento pedagógico salvo. 🧭');
    } catch (e) { save.disabled = false; toast(e.message); }
  };
  $('#pedPrintAllTeacher').onclick = () =>
    printPedagogical(list, 'Acompanhamento pedagógico — todos os professores', 'professor');
  $('#pedPrintAllCoord').onclick = () =>
    printPedagogical(list, 'Acompanhamento pedagógico — todos os professores', 'coordenacao');
  const pptP = $('#pedPrintTeacherProf'), pptC = $('#pedPrintTeacherCoord');
  if (pptP) pptP.onclick = () => printPedagogical(
    list.filter(f => f.teacher_id === selTeacher.id),
    'Acompanhamento pedagógico — ' + (selTeacher.name || selTeacher.email), 'professor');
  if (pptC) pptC.onclick = () => printPedagogical(
    list.filter(f => f.teacher_id === selTeacher.id),
    'Acompanhamento pedagógico — ' + (selTeacher.name || selTeacher.email), 'coordenacao');
  el.querySelectorAll('[data-ped-print-prof]').forEach(b => b.onclick = () => {
    const f = list.find(x => x.id === +b.dataset.pedPrintProf);
    if (f) printPedagogical([f], 'Acompanhamento pedagógico — ' + (f.teacher_name || 'professor'), 'professor');
  });
  el.querySelectorAll('[data-ped-print-coord]').forEach(b => b.onclick = () => {
    const f = list.find(x => x.id === +b.dataset.pedPrintCoord);
    if (f) printPedagogical([f], 'Acompanhamento pedagógico — ' + (f.teacher_name || 'professor'), 'coordenacao');
  });
  el.querySelectorAll('[data-ped-del]').forEach(b => b.onclick = async () => {
    if (!confirm('Excluir este acompanhamento pedagógico?')) return;
    try { await del('pedagogical_followups', '?id=eq.' + b.dataset.pedDel);
      await loadData(); renderSchool(); toast('Acompanhamento excluído.'); }
    catch (e) { toast(e.message); }
  });
  el.querySelectorAll('[data-ped-send]').forEach(b => b.onclick = async () => {
    const f = list.find(x => x.id === +b.dataset.pedSend);
    if (f && !f.topics && !Object.keys(f.sections || {}).length && !f.mediation_options) return toast('Este registro está vazio: marque tópicos, seções ou combinados antes de enviar a notificação.');
    try { await patch('pedagogical_followups', '?id=eq.' + b.dataset.pedSend,
        { sent_to_teacher: true, sent_teacher_at: new Date().toISOString(), teacher_ack_at: null });
      await loadData(); renderSchool();
      toast('Notificação enviada ao professor. A ciência registra sozinha quando ele entrar. 🔔'); }
    catch (e) { toast(e.message + ' Rode o SQL atualizar-2026-12-27b.sql no Supabase.'); }
  });
  el.querySelectorAll('[data-ped-unsend]').forEach(b => b.onclick = async () => {
    try { await patch('pedagogical_followups', '?id=eq.' + b.dataset.pedUnsend,
        { sent_to_teacher: false, sent_teacher_at: null, teacher_ack_at: null });
      await loadData(); renderSchool(); toast('Notificação retirada do professor.'); }
    catch (e) { toast(e.message); }
  });
  el.querySelectorAll('[data-ped-comp]').forEach(b => b.onclick = async () => {
    const [id, comp] = b.dataset.pedComp.split(':');
    const send = confirm('Registrar "' +
      ({ cumpriu: 'Cumpriu', parcialmente: 'Parcialmente', nao_atendido: 'Não atendido' }[comp]) +
      '"?\n\nOK = registrar E enviar ao professor.\nCancelar = registrar só no perfil dele (professor não vê).');
    try {
      await patch('pedagogical_followups', '?id=eq.' + id,
        { compliance: comp, compliance_at: new Date().toISOString(),
          compliance_sent: send });
      if (send) {
        const f = list.find(x => x.id === +id);
        await insert('teacher_notices', [{ title: '🧭 Acompanhamento pedagógico — cumprimento',
          body: 'A coordenação registrou: ' +
            ({ cumpriu: '✅ você cumpriu o combinado.',
               parcialmente: '🟡 você cumpriu parcialmente o combinado.',
               nao_atendido: '🔴 o combinado não foi atendido.' }[comp]) +
            (f?.topics ? '\nTópicos: ' + f.topics : '') +
            (f && pedPublicText(f) ? '\n' + pedPublicText(f) : ''),
          audience: 'professor', teacher_id: f?.teacher_id,
          author_id: profile.id, author_name: profile.name || profile.email }]);
      }
      await loadData(); renderSchool();
      toast(send ? 'Cumprimento registrado e enviado ao professor. 📨'
                 : 'Cumprimento registrado só no perfil (professor não viu). 🔒');
    } catch (e) { toast('Não salvou: rode o SQL atualizar-2026-12-27d.sql. (' + dbErrorPT(e) + ')'); }
  });
  el.querySelectorAll('[data-ped-comp-send]').forEach(b => b.onclick = async () => {
    const f = list.find(x => x.id === +b.dataset.pedCompSend);
    try {
      await patch('pedagogical_followups', '?id=eq.' + f.id, { compliance_sent: true });
      await insert('teacher_notices', [{ title: '🧭 Acompanhamento pedagógico — cumprimento',
        body: 'A coordenação registrou: ' +
          ({ cumpriu: '✅ você cumpriu o combinado.',
             parcialmente: '🟡 você cumpriu parcialmente o combinado.',
             nao_atendido: '🔴 o combinado não foi atendido.' }[f.compliance] || f.compliance) +
          (f.topics ? '\nTópicos: ' + f.topics : '') +
          (pedPublicText(f) ? '\n' + pedPublicText(f) : ''),
        audience: 'professor', teacher_id: f.teacher_id,
        author_id: profile.id, author_name: profile.name || profile.email }]);
      await loadData(); renderSchool(); toast('Cumprimento enviado ao professor. 📨');
    } catch (e) { toast(dbErrorPT(e)); }
  });
  bindSignalFilter(el);
}
function bindPedTabs(el) {
  el.querySelectorAll('[data-ped-tab]').forEach(b => b.onclick = () => {
    ui.pedTab = b.dataset.pedTab; renderSchool(); });
}


/* ---------- Recados por mês ----------
   Padrão: só o mês atual na tela (não acumula tudo). ‹ › navega,
   seletor pula para qualquer mês; pendentes da coordenação ficam
   sempre visíveis fora deste filtro. */
const noticeMonthKey = d => String(d || '').slice(0, 7);
const noticeCurrentMonth = () => noticeMonthKey(todayISO());
function noticeMonthOf(key) {
  const m = (ui.noticeMonths || {})[key];
  return /^\d{4}-\d{2}$/.test(m || '') ? m : noticeCurrentMonth();
}
function noticeMonthShift(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
const noticeMonthLabel = month => {
  const [y, m] = month.split('-').map(Number);
  const label = new Date(y, m - 1, 1)
    .toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return label.charAt(0).toUpperCase() + label.slice(1);
};
function noticeMonthFilter(key, items, dateOf) {
  const month = noticeMonthOf(key);
  const filtered = items.filter(n => noticeMonthKey(dateOf(n)) === month);
  const isCurrent = month === noticeCurrentMonth();
  const html = `<div class="month-nav">
    <button type="button" class="secondary" data-notice-month="${key}:-1" aria-label="Mês anterior">‹ anterior</button>
    <b>${noticeMonthLabel(month)}</b>
    <button type="button" class="secondary" data-notice-month="${key}:1" ${isCurrent ? 'disabled' : ''} aria-label="Próximo mês">próximo ›</button>
    <label class="month-pick">Ir para <input type="month" data-notice-month-input="${key}" value="${month}" max="${noticeCurrentMonth()}"></label>
    ${isCurrent ? '' : `<button type="button" class="secondary" data-notice-month="${key}:0">Este mês</button>`}
    <span class="muted">${filtered.length} neste mês · ${items.length} no total</span>
  </div>`;
  return { month, filtered, html };
}
function bindNoticeMonthNav(el, rerender) {
  el.querySelectorAll('[data-notice-month]').forEach(b => b.onclick = () => {
    const [key, delta] = b.dataset.noticeMonth.split(':');
    ui.noticeMonths = ui.noticeMonths || {};
    ui.noticeMonths[key] = +delta === 0 ? noticeCurrentMonth()
      : noticeMonthShift(noticeMonthOf(key), +delta);
    rerender();
  });
  el.querySelectorAll('[data-notice-month-input]').forEach(inp => inp.onchange = () => {
    if (!/^\d{4}-\d{2}$/.test(inp.value)) return;
    ui.noticeMonths = ui.noticeMonths || {};
    ui.noticeMonths[inp.dataset.noticeMonthInput] =
      inp.value > noticeCurrentMonth() ? noticeCurrentMonth() : inp.value;
    rerender();
  });
}

/* ---------- Recados aos professores (coordenação envia) ---------- */
function viewTeacherNoticesAdmin(el, tabs, teachers) {
  if (!Array.isArray(state.teacherNotices)) {
    el.innerHTML = `<div class="card"><h3>📣 Recados aos professores</h3>${tabs}${pedMigrationWarn()}</div>`;
    bindPedTabs(el); return;
  }
  const notices = teacherNoticesList();
  const reads = noticeReadsList();
  const nameOf = id => (state.profiles || []).find(p => p.id === id)?.name ||
    (state.profiles || []).find(p => p.id === id)?.email || 'professor';
  const seenOf = n => reads.filter(r => r.notice_id === n.id);
  const monthView = noticeMonthFilter('coordProf', notices, n => n.created_at);
  el.innerHTML = `<div class="card" id="recados-professores"><h3>📣 Recados aos professores (${notices.length})</h3>
    ${tabs}
    <p class="muted">Comunicação <b>exclusiva para professores</b>: recado geral ou para um professor.
    Na aba <b>Recados da coordenação</b> do professor fica sinalizado 🔴 quando há recado novo,
    e o <b>visto</b> é registrado quando ele abre a aba. Aqui você vê quem já viu.</p>
    <label>Título <input id="tnTitle" placeholder="Ex.: Reunião pedagógica sexta"></label>
    <label>Recado <textarea id="tnBody" rows="3" placeholder="Escreva o recado para os professores…"></textarea></label>
    <div class="row">
      <label>Enviar para <select id="tnAudience">
        <option value="todos">Todos os professores</option>
        <option value="professor" ${ui.pedTeacherId ? 'selected' : ''}>Um professor</option></select></label>
      <label>Professor <select id="tnTeacher">${teachers.map(t =>
        `<option value="${t.id}" ${ui.pedTeacherId === t.id ? 'selected' : ''}>${esc(t.name || t.email)}${t.subject ? ' · ' + esc(t.subject) : ''}</option>`).join('')
        || '<option value="">Nenhum professor cadastrado</option>'}</select></label>
    </div>
    <button id="tnSave">📣 Enviar recado</button>
  </div>
  <div class="card"><h3>Recados enviados e visualização</h3>
    ${monthView.html}
    ${monthView.filtered.map(n => { const seen = seenOf(n);
      const total = n.audience === 'todos' ? teachers.length : 1;
      return `<div class="rede-update"><b>${esc(n.title || '(sem título)')}</b>
        <span class="badge ${n.audience === 'todos' ? 'info' : 'ok'}">${n.audience === 'todos' ? 'Todos os professores' : esc(nameOf(n.teacher_id))}</span>
        <span class="muted">${fmtDateTime(n.created_at)} · por ${esc(n.author_name || 'coordenação')}</span>
        <br>${esc(n.body)}
        <br><span class="muted">👀 Visto por ${seen.length} de ${total} professor(es)${seen.length
          ? ': ' + seen.map(r => esc(nameOf(r.profile_id)) + ' (' + fmtDateTime(r.read_at) + ')').join(', ')
          : ' — ninguém viu ainda'}</span>
        <button class="secondary" data-tn-del="${n.id}">Excluir recado</button></div>`; }).join('')
      || '<p class="muted">Nenhum recado neste mês. Use ‹ anterior ou o seletor para ver meses anteriores.</p>'}
  </div>`;
  bindPedTabs(el);
  bindNoticeMonthNav(el, renderSchool);
  $('#tnSave').onclick = async () => {
    const title = $('#tnTitle').value.trim(), body = $('#tnBody').value.trim();
    if (!title && !body) return toast('Escreva o título ou o recado.');
    const audience = $('#tnAudience').value;
    const teacherId = audience === 'professor' ? $('#tnTeacher').value : null;
    if (audience === 'professor' && !teacherId) return toast('Escolha o professor.');
    try {
      await insert('teacher_notices', [{ title, body, audience,
        teacher_id: teacherId, author_id: profile.id,
        author_name: profile.name || profile.email }]);
      await audit('Recado aos professores', title || body.slice(0, 60));
      await loadData(); renderSchool(); toast('Recado enviado aos professores. 📣');
    } catch (e) { toast(e.message); }
  };
  el.querySelectorAll('[data-tn-del]').forEach(b => b.onclick = async () => {
    if (!confirm('Excluir este recado?')) return;
    try { await del('teacher_notices', '?id=eq.' + b.dataset.tnDel);
      await loadData(); renderSchool(); toast('Recado excluído.'); }
    catch (e) { toast(e.message); }
  });
}

/* ---------- Recados (visão do professor) ---------- */
function viewRecadosProfessor(el) {
  const pedAll = Array.isArray(state.teacherPedNotices) ? state.teacherPedNotices : [];
  const pedMonth = noticeMonthFilter('profPed', pedAll, n => n.date || n.sent_teacher_at);
  const pedNotices = pedMonth.filtered;
  const pedCard = pedAll.length ? `<div class="card"><h3>🔔 Notificações da coordenação (${pedNotices.length} no mês · ${pedAll.length} no total)</h3>
    ${pedMonth.html}
    <p class="muted">Devolutiva do acompanhamento pedagógico, completa como na impressão —
    tópicos, seções de orientação e combinados. Postura, observação escrita e notas internas
    são só da coordenação e não aparecem aqui.
    Sua <b>ciência é registrada automaticamente</b> ao abrir. Você pode responder
    com um <b>comentário de devolutiva</b> em cada notificação.</p>
    ${pedNotices.map(n => `<div class="rede-update">${signalBadge(n.signal)}
      <b>${fmtDate(n.date)}</b> — ${esc(n.topics || 'Acompanhamento pedagógico')}
      ${pedPublicHtml(n)}
      ${n.compliance_sent && n.compliance ? '<br><b>Cumprimento:</b> ' +
        esc({ cumpriu: '✅ Cumpriu', parcialmente: '🟡 Parcialmente', nao_atendido: '🔴 Não atendido' }[n.compliance] || n.compliance) : ''}
      <br><span class="muted">enviado por ${esc(n.author_name || 'coordenação')}${n.sent_teacher_at ? ' em ' + fmtDateTime(n.sent_teacher_at) : ''}
      · ${n.teacher_ack_at ? '✅ ciente em ' + fmtDateTime(n.teacher_ack_at) : '⏳ ciência será registrada ao entrar'}</span>
      <label>💬 Sua devolutiva (comentário para a coordenação)
        <textarea id="ped-comment-${n.id}" rows="2" placeholder="Escreva sua resposta sobre esta notificação…">${esc(n.teacher_comment || '')}</textarea></label>
      <button class="secondary" data-ped-comment="${n.id}">📨 Enviar devolutiva</button></div>`).join('')
      || '<p class="muted">Nenhuma notificação neste mês.</p>'}
    <p class="muted">${SIGNAL_LEGEND}</p></div>` : '';
  if (!Array.isArray(state.teacherNotices)) {
    el.innerHTML = pedCard + `<div class="card"><h3>📣 Recados da coordenação</h3>${pedMigrationWarn()}</div>`;
    bindNoticeMonthNav(el, renderSchool);
    return;
  }
  const notices = teacherNoticesList();
  const seen = new Set(noticeReadsList().filter(r => r.profile_id === profile.id).map(r => r.notice_id));
  const unread = notices.filter(n => !seen.has(n.id));
  const monthView = noticeMonthFilter('profCoord', notices, n => n.created_at);
  const shownUnread = monthView.filtered.filter(n => !seen.has(n.id));
  el.innerHTML = pedCard + `<div class="card" id="recados"><h3>📣 Recados da coordenação e do ADM (${monthView.filtered.length} no mês · ${notices.length} no total)</h3>
    ${monthView.html}
    <p class="muted">${unread.length
      ? '🔴 Você tem <b>' + unread.length + ' recado(s) novo(s)</b>. Ao abrir esta aba, o visto é registrado para a coordenação.'
      : 'Nenhum recado novo. Os recados ficam guardados aqui.'}</p>
    ${monthView.filtered.map(n => `<div class="card">
      <b>${esc(n.title || '(sem título)')}</b>
      ${seen.has(n.id) ? '<span class="badge ok">visto</span>' : '<span class="badge vermelha">🔴 novo</span>'}
      <span class="badge ${n.audience === 'todos' ? 'info' : 'ok'}">${n.audience === 'todos' ? 'Para todos os professores' : 'Para você'}</span>
      <span class="muted">${fmtDateTime(n.created_at)} · ${esc(n.author_name || 'coordenação')}</span>
      <p>${esc(n.body)}</p></div>`).join('')
      || '<p class="muted">Nenhum recado neste mês. Use ‹ anterior ou o seletor para ver meses anteriores.</p>'}
  </div>`;
  bindNoticeMonthNav(el, renderSchool);
  el.querySelectorAll('[data-ped-comment]').forEach(b => b.onclick = async () => {
    const id = +b.dataset.pedComment;
    const comment = ($('#ped-comment-' + id)?.value || '').trim();
    if (!comment) return toast('Escreva o comentário da devolutiva antes de enviar.');
    try {
      const r = await rpc('teacher_comment_pedagogical',
        { p_id: id, p_comment: comment });
      if (r && r.ok === false) return toast(r.error || 'Não foi possível enviar.');
      await loadData(); renderSchool();
      toast('Devolutiva enviada para a coordenação. 💬');
    } catch (e) {
      toast('Não salvou: rode o SQL atualizar-2026-12-27g.sql. (' + dbErrorPT(e) + ')');
    }
  });
  // Abrir os recados marca o CIENTE do acompanhamento pedagógico
  // (parte pública) automaticamente, sem botão.
  if (profile.role === 'professor' && pedAll.some(n => !n.teacher_ack_at)) {
    rpc('teacher_ack_pedagogical', {}).then(() => {
      const now = new Date().toISOString();
      pedAll.forEach(n => { if (!n.teacher_ack_at) n.teacher_ack_at = now; });
    }).catch(() => {});
  }
  // Registrar visto só dos recados exibidos neste mês (não marca
  // como visto o que ficou em outro mês sem ser aberto).
  if (shownUnread.length) markTeacherNoticesSeen(shownUnread.map(n => n.id)).then(() => {
    if (!unreadTeacherNotices().length)
      document.querySelectorAll('[data-view="recados"], [data-drawer="recados"]')
        .forEach(b => { b.textContent = '📣 Recados da coordenação'; });
  });
}

/* ---------- Recados para a turma ----------
   Professor envia recado direcionado à TURMA (tópicos + texto livre)
   para a coordenação aprovar. Aprovado, cai no portal dos pais/
   estudantes daquela turma. Professor nunca publica direto. */
const CLASS_NOTICE_TOPICS = ['Atividade avaliativa', 'Página de livros', 'Prova',
  'Correção', 'Revisão', 'Recuperação', 'Orientação'];
const CLASS_NOTICE_STATUS = { pendente: ['⏳ Aguardando aprovação', 'amarela'],
  aprovado: ['✅ Aprovado — no portal da turma', 'ok'],
  rejeitado: ['⛔ Rejeitado pela coordenação', 'vermelha'] };
const classNoticesList = () => Array.isArray(state?.classNotices) ? state.classNotices : null;
const classNoticesPending = () => (classNoticesList() || []).filter(n => n.status === 'pendente');
const classNoticeBadge = st => { const [l, c] = CLASS_NOTICE_STATUS[st] || [st, 'info'];
  return `<span class="badge ${c}">${l}</span>`; };
const classNoticeMigrationWarn = () => '<p class="imp-alert"><b>Falta ativar no banco:</b> rode o SQL ' +
  '<b>atualizar-recados-turma.sql</b> (ou o CORRIGIR-portal-pais.sql inteiro) no Supabase → Correr, e atualize a página.</p>';
function classNoticeClasses() {
  const year = sortClasses(state.classes.filter(c => c.year === ui.year && classInUnit(c)));
  if (isAdmRole()) return year;
  const mine = new Set((state.teacherClasses || [])
    .filter(tc => tc.profile_id === profile?.id).map(tc => tc.class_id));
  return year.filter(c => mine.has(c.id));
}
const classNoticeLine = n => `<b>${esc(classLabel(classById(n.class_id)) || 'Turma')}</b>
  ${classNoticeBadge(n.status)}
  <span class="muted">${fmtDateTime(n.created_at)} · prof. ${esc(n.teacher_name || '')}${n.teacher_subject ? ' · ' + esc(n.teacher_subject) : ''}</span>
  ${n.topics ? `<br>${n.topics.split(',').map(t => '<span class="badge info">' + esc(t.trim()) + '</span>').join(' ')}` : ''}
  ${n.body ? `<br>${esc(n.body)}` : ''}
  ${n.status !== 'pendente' ? `<br><span class="muted">${n.status === 'aprovado' ? 'Aprovado' : 'Rejeitado'} por ${esc(n.reviewed_by_name || 'coordenação')}${n.reviewed_at ? ' em ' + fmtDateTime(n.reviewed_at) : ''}${n.rejection_reason ? ' · motivo: ' + esc(n.rejection_reason) : ''}</span>` : ''}`;

function viewRecadosTurma(el) {
  const list = classNoticesList();
  if (!list) {
    el.innerHTML = `<div class="card"><h3>📝 Recados para a turma</h3>${classNoticeMigrationWarn()}</div>`;
    return;
  }
  const classes = classNoticeClasses();
  if (!classes.some(c => c.id === ui.classNoticeClassId))
    ui.classNoticeClassId = classes.some(c => c.id === ui.classId) ? ui.classId : classes[0]?.id || null;
  const topics = new Set(ui.classNoticeTopics || []);
  const mine = isAdmRole() ? list : list.filter(n => n.teacher_id === profile.id);
  const minePending = mine.filter(n => n.status === 'pendente');
  const mineDone = mine.filter(n => n.status !== 'pendente');
  const monthView = noticeMonthFilter('meusTurma', mineDone, n => n.created_at || n.reviewed_at);
  el.innerHTML = `<div class="card" id="recados-turma"><h3>📝 Recados para a turma</h3>
    <p class="muted">Escolha a turma, marque os tópicos e escreva o recado.
    Ele vai para a <b>coordenação aprovar</b> — aprovado, aparece no
    <b>portal dos pais/estudantes daquela turma</b>. Nada é publicado sem aprovação.</p>
    <label>Turma ${isAdmRole() ? '' : '(só turmas liberadas para você)'}
      <select id="cnClass">${classes.map(c =>
        `<option value="${c.id}" ${c.id === ui.classNoticeClassId ? 'selected' : ''}>${esc(classLabel(c))} ${esc(c.grade)}</option>`).join('')
        || '<option value="">Nenhuma turma liberada neste ano</option>'}</select></label>
    <p class="occ-cat">Tópicos</p>
    <div class="chips">${CLASS_NOTICE_TOPICS.map(t =>
      `<button type="button" class="chip ${topics.has(t) ? 'on' : ''}" data-class-notice-topic="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <label>Recado <textarea id="cnBody" rows="4"
      placeholder="Ex.: Prova de Matemática sexta, capítulos 3 e 4. Tragam o livro, páginas 42 a 48 para revisão."></textarea></label>
    <button id="cnSend" ${classes.length ? '' : 'disabled'}>📨 Enviar para a coordenação aprovar</button>
    ${isAdmRole() ? `<button class="secondary" id="cnGoApproval">Ver fila de aprovação (${classNoticesPending().length} pendente(s))</button>` : ''}
  </div>
  ${minePending.length ? `<div class="card"><h3>⏳ Aguardando aprovação (${minePending.length})</h3>
    <p class="muted">Pendentes ficam sempre visíveis, em qualquer mês.</p>
    ${minePending.map(n => `<div class="rede-update">${classNoticeLine(n)}
      ${isAdmRole() || n.teacher_id === profile.id ? `
      <details><summary>✏️ Editar antes da aprovação</summary>
        <label>Tópicos (separados por vírgula) <input id="cn-topics-${n.id}" value="${esc(n.topics || '')}"></label>
        <label>Recado <textarea id="cn-body-${n.id}" rows="3">${esc(n.body || '')}</textarea></label>
        <button class="secondary" data-cn-edit="${n.id}">Salvar edição</button>
        <button class="secondary" data-cn-del="${n.id}">Excluir recado</button>
      </details>` : ''}
    </div>`).join('')}
  </div>` : ''}
  <div class="card"><h3>${isAdmRole() ? 'Recados enviados' : 'Meus recados enviados'} (${monthView.filtered.length} no mês · ${mineDone.length} no total)</h3>
    ${monthView.html}
    ${monthView.filtered.map(n => `<div class="rede-update">${classNoticeLine(n)}
      ${n.status === 'pendente' && (isAdmRole() || n.teacher_id === profile.id) ? `
      <details><summary>✏️ Editar antes da aprovação</summary>
        <label>Tópicos (separados por vírgula) <input id="cn-topics-${n.id}" value="${esc(n.topics || '')}"></label>
        <label>Recado <textarea id="cn-body-${n.id}" rows="3">${esc(n.body || '')}</textarea></label>
        <button class="secondary" data-cn-edit="${n.id}">Salvar edição</button>
        <button class="secondary" data-cn-del="${n.id}">Excluir recado</button>
      </details>` : ''}
    </div>`).join('') || '<p class="muted">Nenhum recado neste mês. Use ‹ anterior ou o seletor para ver meses anteriores.</p>'}
  </div>`;
  bindNoticeMonthNav(el, renderSchool);
  const sel = $('#cnClass');
  if (sel) sel.onchange = e => { ui.classNoticeClassId = +e.target.value; };
  el.querySelectorAll('[data-class-notice-topic]').forEach(b => b.onclick = () => {
    const t = b.dataset.classNoticeTopic;
    ui.classNoticeTopics = topics.has(t) ? [...topics].filter(x => x !== t) : [...topics, t];
    b.classList.toggle('on');
  });
  const goA = $('#cnGoApproval');
  if (goA) goA.onclick = () => { ui.pedTab = 'recadosturma'; ui.view = 'pedagogico'; renderSchool(); };
  $('#cnSend').onclick = async () => {
    const classId = +($('#cnClass')?.value || 0);
    const body = $('#cnBody').value.trim();
    if (!classId) return toast('Escolha a turma do recado.');
    if (!ui.classNoticeTopics?.length && !body)
      return toast('Marque um tópico ou escreva o recado antes de enviar.');
    try {
      $('#cnSend').disabled = true;
      await insert('class_notices', [{
        class_id: classId, teacher_id: profile.id,
        teacher_name: profile.name || profile.email,
        teacher_subject: profile.subject || '',
        topics: (ui.classNoticeTopics || []).join(', '), body,
        status: 'pendente' }]);
      ui.classNoticeTopics = [];
      await audit('Recado para a turma (aguardando aprovação)',
        classLabel(classById(classId)) + (body ? ' · ' + body.slice(0, 60) : ''));
      await loadData(); renderSchool();
      toast('Recado enviado para a coordenação aprovar. 📝');
    } catch (e) { $('#cnSend').disabled = false; toast('Não enviou: ' + dbErrorPT(e)); }
  };
  bindClassNoticeEditButtons(el);
}
function bindClassNoticeEditButtons(el) {
  el.querySelectorAll('[data-cn-edit]').forEach(b => b.onclick = async () => {
    const id = b.dataset.cnEdit;
    try {
      await patch('class_notices', '?id=eq.' + id, {
        topics: $('#cn-topics-' + id).value.trim(),
        body: $('#cn-body-' + id).value.trim() });
      await loadData(); renderSchool(); toast('Recado atualizado. 📝');
    } catch (e) { toast('Não salvou: ' + dbErrorPT(e)); }
  });
  el.querySelectorAll('[data-cn-del]').forEach(b => b.onclick = async () => {
    if (!confirm('Excluir este recado para a turma?')) return;
    try { await del('class_notices', '?id=eq.' + b.dataset.cnDel);
      await loadData(); renderSchool(); toast('Recado excluído.'); }
    catch (e) { toast(e.message); }
  });
}

/* Fila da coordenação (aba em Acompanhamento pedagógico): aprovar,
   rejeitar com motivo, editar antes de aprovar. Registro do fluxo
   fica no próprio recado (quem aprovou/rejeitou e quando). */
function viewClassNoticesApproval(el, tabs) {
  const list = classNoticesList();
  if (!list) {
    el.innerHTML = `<div class="card"><h3>📝 Recados para a turma — aprovação</h3>${tabs}${classNoticeMigrationWarn()}</div>`;
    bindPedTabs(el); return;
  }
  const pending = list.filter(n => n.status === 'pendente');
  const done = list.filter(n => n.status !== 'pendente');
  const monthView = noticeMonthFilter('coordTurma', done, n => n.reviewed_at || n.created_at);
  el.innerHTML = `<div class="card" id="recados-turma-aprovacao"><h3>📝 Recados para a turma — aprovação da coordenação (${pending.length} pendente(s))</h3>
    ${tabs}
    <p class="muted">Recado de professor para a turma só cai no <b>portal dos pais/estudantes</b>
    depois que você aprova aqui. Dá para <b>editar tópicos/texto antes de aprovar</b>
    e rejeitar com motivo (o professor vê o status e o motivo).</p>
    ${pending.map(n => `<div class="rede-update">${classNoticeLine(n)}
      <label>Tópicos (separados por vírgula) <input id="cn-topics-${n.id}" value="${esc(n.topics || '')}"></label>
      <label>Recado <textarea id="cn-body-${n.id}" rows="3">${esc(n.body || '')}</textarea></label>
      <label>Motivo se rejeitar (opcional) <input id="cn-reject-${n.id}" placeholder="Ex.: conferir a data da prova"></label>
      <button data-cn-approve="${n.id}">✅ Aprovar e publicar no portal da turma</button>
      <button class="secondary" data-cn-edit="${n.id}">Salvar edição</button>
      <button class="danger" data-cn-reject="${n.id}">⛔ Rejeitar</button>
    </div>`).join('') || '<p class="muted">Nenhum recado aguardando aprovação. 🎉</p>'}
  </div>
  <div class="card"><h3>Registro do fluxo (${monthView.filtered.length} no mês · ${done.length} no total)</h3>
    ${monthView.html}
    ${monthView.filtered.map(n => `<div class="rede-update">${classNoticeLine(n)}
      ${n.status === 'aprovado' ? `<button class="secondary" data-cn-unpublish="${n.id}">Retirar do portal (voltar a pendente)</button>` : ''}
    </div>`).join('') || '<p class="muted">Nenhum registro neste mês. Use ‹ anterior ou o seletor para ver meses anteriores.</p>'}
  </div>`;
  bindPedTabs(el);
  bindNoticeMonthNav(el, renderSchool);
  bindClassNoticeEditButtons(el);
  const review = async (id, status) => {
    const n = list.find(x => x.id === +id);
    try {
      await patch('class_notices', '?id=eq.' + id, {
        topics: $('#cn-topics-' + id)?.value.trim() ?? n?.topics ?? '',
        body: $('#cn-body-' + id)?.value.trim() ?? n?.body ?? '',
        status,
        reviewed_by: profile.id,
        reviewed_by_name: profile.name || profile.email,
        reviewed_at: new Date().toISOString(),
        rejection_reason: status === 'rejeitado'
          ? ($('#cn-reject-' + id)?.value.trim() || '') : '' });
      await audit(status === 'aprovado' ? 'Aprovou recado para a turma' : 'Rejeitou recado para a turma',
        classLabel(classById(n?.class_id)) + ' · prof. ' + (n?.teacher_name || ''));
      await loadData(); renderSchool();
      toast(status === 'aprovado'
        ? 'Recado aprovado: já está no portal dos pais/estudantes da turma. ✅'
        : 'Recado rejeitado. O professor vê o status e o motivo.');
    } catch (e) { toast('Não salvou: ' + dbErrorPT(e)); }
  };
  el.querySelectorAll('[data-cn-approve]').forEach(b => b.onclick = () => review(b.dataset.cnApprove, 'aprovado'));
  el.querySelectorAll('[data-cn-reject]').forEach(b => b.onclick = () => review(b.dataset.cnReject, 'rejeitado'));
  el.querySelectorAll('[data-cn-unpublish]').forEach(b => b.onclick = async () => {
    try {
      await patch('class_notices', '?id=eq.' + b.dataset.cnUnpublish,
        { status: 'pendente', reviewed_by: null, reviewed_by_name: '',
          reviewed_at: null, rejection_reason: '' });
      await loadData(); renderSchool(); toast('Recado retirado do portal e voltou para a fila.');
    } catch (e) { toast(e.message); }
  });
}

function historicoModal(sid) {
  const s = studentById(sid); if (!s) return;
  const sc = studentClass(sid);
  const warns = state.warnings.filter(w => w.student_id === sid)
    .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const obs = visibleObservations(sid);
  const timeline = [
    ...warns.map(w => ({ date: w.date, html: `<span class="badge ${w.severity}">${SEVERITY[w.severity]}</span> <b>Notificação/Mediação</b> — ${esc(w.occurrence)}${w.measure ? '<br><span class="muted">' + esc(w.measure) + '</span>' : ''}<br><span class="muted">por ${esc(w.created_by || 'escola')} · retorno: ${esc(guardianStatus(sid,'advertencia',w.id,w.date).label)}</span>` })),
    ...absencesOf(sid).map(a => { const j = justificationForAbsence(a);
      return { date: a.date, html: `<b>Falta</b> <button type="button" class="secondary" data-abs-just="${a.id}">Ver justificativa</button>` +
        (j ? `<br>${justificationHtml(j)}` : `<br><span class="muted">${esc(guardianStatus(sid, 'falta', a.id, a.date).label)}</span>`) }; }),
    ...obs.map(o => ({ date: o.date, html: `<b>Observação oral</b> — ${obsLine(o)}${isAdmRole() ? ` <button class="secondary" data-hist-conselho="${o.id}" data-on="${o.include_conselho ? 1 : 0}">${o.include_conselho ? 'Retirar do Conselho' : 'Incluir no Conselho'}</button>` : ''}` })),
  ].sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  modal(`<h3>Histórico — ${esc(s.name)}</h3>
    <p class="muted">Turma ${esc(sc.c?.name || '—')} · Nº ${sc.call === 999 ? '—' : sc.call} · Matrícula ${esc(s.enrollment)}<br>
    Responsável: ${esc(s.guardian_name)} — <b>${esc(s.guardian_phone || 'sem telefone')}</b></p>
    <p><b>${warns.length} notificação/mediação(s)</b> · <b>${obs.length} observação(ões) oral(is)</b> ${isAdmRole() ? '(coordenação/ADM vê de todos os professores)' : '(você vê as suas)'} · ${absencesOf(sid).length} falta(s)<br>
    ${freqLine(sid)} <span class="muted">(${FREQ_RULE})</span></p>
    <h4>Faltas e justificativas (${absencesOf(sid).length} falta(s) · ${justificationsOf(sid).length} justificativa(s))</h4>
    ${absencesOf(sid).sort((a, b) => b.date.localeCompare(a.date)).map(absenceLineHtml).join('')
      || '<p class="muted">Nenhuma falta registrada.</p>'}
    <h4>Linha do tempo (faltas, notificações/mediações + anotações do dia a dia)</h4>
    ${timeline.map(t => `<p><b>${fmtDate(t.date)}</b> — ${t.html}</p>`).join('') || '<p class="muted">Nenhum registro ainda.</p>'}
    ${isAdmRole() ? '<button id="histEdit">✏️ Editar contato / cadastro</button>' : ''}
    <button id="histObs" class="secondary">Registrar observação / falta de hoje</button>
    <button id="histAcomp" class="secondary">📋 Acompanhamentos (${visibleFollowups(sid).length})</button>
    ${canModule('alerta') ? `<button id="histBusca" class="secondary">🔎 Busca ativa / retorno (${activeSearchOf(sid).length})</button>` : ''}
    <button id="histAlert" class="secondary">⚠️ Alerta pedagógico (${visibleAlerts(sid).filter(a => a.status === 'aberta').length} aberta(s))</button>
    <button id="histPrint" class="secondary">🖨 Imprimir histórico</button>`);
  bindAbsenceJustButtons(document, () => historicoModal(sid));
  document.querySelectorAll('[data-hist-conselho]').forEach(b => b.onclick = async () => {
    try {
      await patch('observations', '?id=eq.' + b.dataset.histConselho, { include_conselho: b.dataset.on !== '1' });
      await loadData(); renderSchool(); historicoModal(sid);
      toast(b.dataset.on === '1' ? 'Observação retirada do Conselho.' : 'Observação incluída no Conselho.');
    } catch (e) { toast(e.message); }
  });
  $('#histObs').onclick = () => studentDayModal(sid, sc.c?.id || ui.classId);
  $('#histAcomp').onclick = () => acompanhamentosModal(sid, sc.c?.id || ui.classId);
  const _hb = $('#histBusca'); if (_hb) _hb.onclick = () => buscaAtivaModal(sid, sc.c?.id || ui.classId);
  $('#histAlert').onclick = () => alertaPedagogicoModal(sid, sc.c?.id || ui.classId);
  const he = $('#histEdit'); if (he) he.onclick = () => studentModal({ ...s, call_number: sc.call === 999 ? null : sc.call });
  $('#histPrint').onclick = () => {
    const win = window.open('', '_blank');
    win.document.write(`<html><head><title>Histórico</title><style>body{font-family:Arial,sans-serif;margin:32px} p{margin:6px 0}</style></head>
      <body>${printBrandHeader('Histórico do aluno')}<h1>Histórico — ${esc(s.name)}</h1><p>Turma ${esc(sc.c?.name || '')} · Matrícula ${esc(s.enrollment)} · Responsável ${esc(s.guardian_name)} ${esc(s.guardian_phone || '')}</p>
      ${timeline.map(t => `<p><b>${fmtDate(t.date)}</b> — ${t.html}</p>`).join('')}
      <script>window.onload=()=>window.print()<\/script></body></html>`);
    win.document.close();
  };
}

function fichaModal(sid) {
  const s = studentById(sid); if (!s) return;
  const abs = absencesOf(sid), warns = state.warnings.filter(w => w.student_id === sid);
  const years = state.enrollments.filter(e => e.student_id === sid).sort((a, b) => a.year - b.year);
  modal(`<h3>${esc(s.name)}</h3>
    <p>Matrícula: <b>${esc(s.enrollment)}</b><br>Responsável: ${esc(s.guardian_name)} — ${esc(s.guardian_phone)}
    ${s.cpf ? `<br>CPF: ${esc(s.cpf)} · Nascimento: ${fmtDate(s.birth_date)}<br>Endereço: ${esc(s.address)}<br>E-mail resp.: ${esc(s.guardian_email)}` : ''}</p>
    <h4>Progresso por ano</h4>
    ${years.map(e => `<p>${e.year}: turma ${esc(classById(e.class_id)?.name || '')} nº ${e.call_number ?? '—'} ·
      ${abs.filter(a => a.date.startsWith(String(e.year))).length} falta(s) ·
      ${warns.filter(w => w.date.startsWith(String(e.year))).length} notificação/mediação(s) ·
      ${freqLine(sid, e.year + '-01-01', e.year + '-12-31')}</p>`).join('')}
    <p class="muted">${FREQ_RULE}</p>
    <h4>Faltas e justificativas (${abs.length} falta(s) · ${justificationsOf(sid).length} justificativa(s))</h4>
    ${[...abs].sort((a, b) => b.date.localeCompare(a.date)).map(absenceLineHtml).join('') || '<p class="muted">Nenhuma.</p>'}
    ${canModule('advertencias') ? `<h4>Notificações / Mediações (${warns.length})</h4>
    ${warns.map(w => `<p>${fmtDate(w.date)} <span class="badge ${w.severity}">${SEVERITY[w.severity]}</span> ${esc(w.occurrence)}</p>`).join('') || '<p class="muted">Nenhuma.</p>'}` : ''}
    ${schoolSession && !isSecretaria() ? `<h4>Observações orais ${isAdmRole() ? '(de todos os professores)' : '(suas)'} (${visibleObservations(sid).length})</h4>
    ${visibleObservations(sid).map(o => `<p>${obsLine(o)}</p>`).join('') || '<p class="muted">Nenhuma.</p>'}
    <button id="fichaObs" class="secondary">Registrar observação / falta de hoje</button>
    <h4>Acompanhamentos (${visibleFollowups(sid).length}) — não saem no Conselho</h4>
    ${visibleFollowups(sid).map(f => `<p>${followLine(f)}</p>`).join('') || '<p class="muted">Nenhum.</p>'}
    <button id="fichaAcomp" class="secondary">📋 Acompanhamentos</button>
    ${canModule('alerta') ? `<button id="fichaBusca" class="secondary">🔎 Busca ativa / retorno (${activeSearchOf(sid).length})</button>` : ''}
    <button id="fichaAlert" class="secondary">⚠️ Alerta pedagógico (${visibleAlerts(sid).filter(a => a.status === 'aberta').length} aberta(s))</button>` : ''}
    ${schoolSession && canWhatsAppFamilies() ? contactsSchoolHtml(sid) : ''}
    ${isCadastroRole() ? '<button id="fichaEdit">Editar cadastro</button>' : ''}`);
  bindAbsenceJustButtons(document, () => fichaModal(sid));
  const b = $('#fichaEdit'); if (b) b.onclick = () => studentModal({ ...s, call_number: years.find(e => e.year === ui.year)?.call_number });
  const bo = $('#fichaObs'); if (bo) bo.onclick = () => studentDayModal(sid, studentClass(sid).c?.id || ui.classId);
  const ba = $('#fichaAcomp'); if (ba) ba.onclick = () => acompanhamentosModal(sid, studentClass(sid).c?.id || ui.classId);
  const bb = $('#fichaBusca'); if (bb) bb.onclick = () => buscaAtivaModal(sid, studentClass(sid).c?.id || ui.classId);
  const bp = $('#fichaAlert'); if (bp) bp.onclick = () => alertaPedagogicoModal(sid, studentClass(sid).c?.id || ui.classId);
  if (schoolSession) bindContactsSchool(document, () => fichaModal(sid));
}

/* ---------- Anexo de atestado (bucket privado 'atestados') ---------- */
const ATESTADO_ALERT = '⚠ Mesmo anexando o atestado médico aqui, o aluno deve levar o original para a secretaria da escola.';
const atestadoAlertHtml = () => `<p class="imp-alert"><b>${ATESTADO_ALERT}</b></p>`;
async function guardianCpfAtual() {
  const saved = localStorage.getItem('ba_guardian_cpf') || '';
  if (saved) return saved;
  try {
    const r = await rpc('guardian_my_cpf', {});
    if (r?.cpf) { localStorage.setItem('ba_guardian_cpf', r.cpf); return r.cpf; }
  } catch {}
  return '';
}
async function uploadAtestado(file) {
  // Retorna {path, name} ou lança erro (quem chama salva sem anexo e avisa).
  if (!file) return null;
  const okType = /^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) || file.type === 'application/pdf';
  if (!okType) throw new Error('Anexo precisa ser foto (imagem) ou PDF.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Anexo maior que 5 MB. Envie uma foto menor.');
  const cpf = await guardianCpfAtual();
  if (!cpf) throw new Error('Não identifiquei seu CPF na sessão. Saia e entre de novo para anexar.');
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  const path = cpf + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
  const headers = { apikey: CFG.anon, Authorization: 'Bearer ' + CFG.anon,
    'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'false' };
  if (guardianToken) headers['x-guardian-token'] = guardianToken;
  const res = await fetch(CFG.url + '/storage/v1/object/atestados/' + path,
    { method: 'POST', headers, body: file });
  if (!res.ok) throw new Error('Upload do anexo falhou (erro ' + res.status + ').');
  return { path, name: file.name };
}
async function openAtestado(path) {
  // Bucket privado: baixa com a sessão atual (escola ou responsável) e abre.
  try {
    const headers = { apikey: CFG.anon,
      Authorization: 'Bearer ' + (schoolSession?.access_token || CFG.anon) };
    if (guardianToken && !schoolSession) headers['x-guardian-token'] = guardianToken;
    const res = await fetch(CFG.url + '/storage/v1/object/atestados/' + path, { headers });
    if (!res.ok) throw new Error('erro ' + res.status);
    const url = URL.createObjectURL(await res.blob());
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) {
    toast('Não consegui abrir o anexo (' + e.message + '). Confira se a atualização do banco (SQL) já foi rodada.');
  }
}
const attachmentBtn = ev => ev?.attachment_path
  ? ` <button class="secondary" data-atestado="${esc(ev.attachment_path)}">📎 Abrir documento${ev.attachment_name ? ' (' + esc(ev.attachment_name) + ')' : ''}</button>` : '';
function bindAtestadoButtons(root) {
  (root || document).querySelectorAll('[data-atestado]').forEach(b =>
    b.onclick = () => openAtestado(b.dataset.atestado));
}

/* ---------- Portal do responsável ---------- */
function renderGuardian() {
  topbar('Portal do responsável');
  setupHamburger([['Faltas','#g-faltas',false],['Notificações / Mediações','#g-advertencias',false],
    ['Informativos','#g-informativos',false],['Calendário','#g-calendario',false],
    ['Contatos','#g-contatos',false],
    ['Recados da turma','#g-recados-turma',false],
    ['Avisos do professor','#g-avisos-professor',false],['Sair','__logout',false]]);
  const kids = state.students;
  const s = studentById(ui.childId) || kids[0];
  ui.childId = s.id;
  const abs = absencesOf(s.id).sort((a, b) => b.date.localeCompare(a.date));
  const warns = state.warnings.filter(w => w.student_id === s.id);
  const myClassIds = state.enrollments.filter(e => e.student_id === s.id).map(e => e.class_id);
  const notices = state.notices.filter(n => n.scope === 'todos' ||
    (n.scope === 'aluno' && n.student_id === s.id) ||
    (n.scope === 'turma' && myClassIds.includes(n.class_id)));
  const evOf = (type, id, date) => state.events.filter(e => e.student_id === s.id && e.ref_type === type &&
    (id ? e.ref_id === id : e.ref_date === date));
  const classNoticesParent = (Array.isArray(state.classNoticesParent) ? state.classNoticesParent : [])
    .filter(n => n.student_id === s.id)
    .sort((a, b) => String(b.reviewed_at || b.created_at).localeCompare(String(a.reviewed_at || a.created_at)));
  const parentMonth = noticeMonthFilter('paisTurma', classNoticesParent,
    n => n.reviewed_at || n.created_at);
  $('#app').innerHTML = `
    ${kids.length > 1 ? `<div class="tabs">${kids.map(k =>
      `<button data-kid="${k.id}" class="${k.id === s.id ? 'active' : ''}">${esc(k.name)}</button>`).join('')}</div>` : ''}
    <div class="card">${brandLogoHtml('brand-logo-sm')}<h3>${esc(s.name)}</h3>
      <p class="muted">Matrícula ${esc(s.enrollment)} · ${abs.length} falta(s) · ${warns.length} notificação/mediação(s)</p>
      ${(() => { const vs = Array.isArray(state.guardianVisits)
          ? state.guardianVisits.filter(v => v.student_id === s.id) : [];
        const summoned = warns.filter(w => w.summon_guardian);
        return `<p>📣 Responsável chamado: <b>${vs.filter(v => v.status === 'chamado').length}</b> vez(es) ·
          🤝 compareceu à escola: <b>${vs.filter(v => v.status === 'compareceu').length}</b> vez(es)</p>
        ${summoned.length ? `<p class="imp-alert">📣 <b>CONVOCAÇÃO:</b> a escola pede o
          comparecimento do responsável${summoned[0].summon_message
            ? ' — ' + esc(summoned[0].summon_message) : ''}.
          Veja a notificação/mediação abaixo e confirme ciência.</p>` : ''}`; })()}
    </div>
    <div class="card" id="g-contatos"><h3>Contatos</h3>
      <p><b>Responsável principal:</b> ${esc(s.guardian_name || '—')} — ${esc(s.guardian_phone || 'sem telefone')}</p>
      ${Array.isArray(state.studentContacts)
        ? contactsOf(s.id).map(c => `<p>${contactLine(c)}</p>`).join('')
          || '<p class="muted">Nenhum contato adicional ainda.</p>'
        : '<p class="muted">Contatos adicionais ainda não ativados pela escola.</p>'}
      <p class="muted">Você <b>não pode editar nem excluir</b> contatos ou informações do cadastro.
      Pode apenas <b>adicionar um novo contato</b> abaixo. Para corrigir algum dado,
      procure a secretaria/coordenação.</p>
      <div class="row">
        <input id="gCtName" placeholder="Nome do novo contato">
        <input id="gCtPhone" placeholder="Telefone com DDD" inputmode="tel">
        <input id="gCtRel" placeholder="Parentesco (mãe, pai, avó…)">
        <button id="gCtAdd">➕ Adicionar novo contato</button>
      </div>
    </div>
    <div class="card" id="g-faltas"><h3>Faltas</h3>
      ${abs.length ? `<p class="imp-alert">⚠️ <b>${esc(shortAbsenceNote(s))}</b></p>
      <details><summary>Texto completo do aviso legal</summary>
      <p class="muted">${esc(legalAbsenceText(s))}</p></details>` : ''}
      ${abs.map(a => { const evs = evOf('falta', a.id, a.date);
        const just = evs.find(e => e.kind === 'justificativa');
        return `<div class="card"><b>${fmtDate(a.date)}</b> — turma ${esc(classLabel(classById(a.class_id)))}
          ${just ? `<p><span class="badge ok">${just.source === 'escola' || just.collective_id ? 'Justificada pela escola/coordenação' : 'Justificada'}: ${esc(just.reason)} ${esc(just.message)}</span>${attachmentBtn(just)}</p>
            ${just.attachment_path ? atestadoAlertHtml() : ''}`
          : `<div class="row"><select id="reason-${a.id}">
              <option>Doente</option><option>Falecimento na família</option><option>Falta de transporte</option>
              <option>Chuva / mau tempo</option><option>Consulta médica</option><option>Outro</option></select>
            <input id="just-${a.id}" placeholder="Detalhe (opcional)">
            <label>Anexar atestado/documento (foto ou PDF, até 5 MB — opcional)
              <input type="file" id="file-${a.id}" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"></label>
            ${atestadoAlertHtml()}
            <button data-justify="${a.id}" data-date="${a.date}">Justificar</button>
            <button class="secondary" data-ack="falta:${a.id}:${a.date}">Estou ciente</button></div>`}
        </div>`; }).join('') || '<p class="muted">Nenhuma falta. 🎉</p>'}
    </div>
    <div class="card" id="g-advertencias"><h3>Notificações / Mediações</h3>
      ${warns.map(w => `<div class="card"><b>${fmtDate(w.date)}</b>
        <span class="badge ${w.severity}">${SEVERITY[w.severity]}</span>
        <p>${esc(w.occurrence)}<br><span class="muted">${esc(w.measure)}</span></p>
        ${w.summon_guardian ? `<p class="imp-alert">📣 <b>CONVOCAÇÃO do responsável à escola</b>${w.summon_message ? ': ' + esc(w.summon_message) : ''}</p>` : ''}
        ${evOf('advertencia', w.id, w.date).some(e => e.kind === 'ciente')
          ? '<span class="badge ok">Você confirmou ciência</span>'
          : `<button data-ack="advertencia:${w.id}:${w.date}">Estou ciente</button>`}
        </div>`).join('') || '<p class="muted">Nenhuma notificação/mediação.</p>'}
    </div>
    <div class="card" id="g-informativos"><h3>Informativos da escola</h3>
      ${notices.map(n => `<div class="card"><b>${esc(n.title)}</b>
        <span class="muted">${fmtDate(n.created_at?.slice(0,10))}</span><p>${esc(n.body)}</p>
        ${evOf('informativo', n.id, null).some(e => e.kind === 'ciente')
          ? '<span class="badge ok">Ciente</span>'
          : `<button data-ack="informativo:${n.id}:">Estou ciente</button>`}
        </div>`).join('') || '<p class="muted">Nenhum informativo.</p>'}
    </div>
    <div class="card" id="g-calendario"><h3>Calendário escolar</h3>
      ${state.calendar.filter(c => c.date >= todayISO()).slice(0, 15)
        .map(c => `<p><b>${fmtDate(c.date)}</b> — ${esc(c.title)}</p>`).join('') || '<p class="muted">Sem eventos futuros.</p>'}
    </div>
    <div class="card" id="g-recados-turma"><h3>📝 Recados da turma (${parentMonth.filtered.length} no mês · ${classNoticesParent.length} no total)</h3>
      <p class="muted">Recados do professor para a turma de ${esc(s.name)}, aprovados pela coordenação.
      Mostrando o mês selecionado — use ‹ anterior para ver recados antigos.</p>
      ${parentMonth.html}
      ${parentMonth.filtered
        .map(n => `<div class="card"><b>${esc(classLabel(classById(n.class_id)) || 'Turma')}</b>
          <span class="muted">${fmtDateTime(n.reviewed_at || n.created_at)} · prof. ${esc(n.teacher_name || '')}${n.teacher_subject ? ' · ' + esc(n.teacher_subject) : ''}</span>
          ${n.topics ? `<p>${n.topics.split(',').map(t => '<span class="badge info">' + esc(t.trim()) + '</span>').join(' ')}</p>` : ''}
          ${n.body ? `<p>${esc(n.body)}</p>` : ''}</div>`).join('')
        || '<p class="muted">Nenhum recado da turma neste mês.</p>'}
    </div>
    <div class="card" id="g-avisos-professor"><h3>Avisos do professor</h3>
      <p class="muted">Tópicos de acompanhamento enviados pelo professor (sem detalhe escrito).</p>
      ${(Array.isArray(state.parentFollowups) ? state.parentFollowups : [])
        .filter(f => f.student_id === s.id)
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))
        .map(f => `<div class="card"><b>${fmtDate(f.date)}</b>
          <span class="muted">prof. ${esc(f.teacher_name || '')}</span>
          <p>${esc(f.topics)}</p></div>`).join('') || '<p class="muted">Nenhum aviso do professor ainda.</p>'}
    </div>`;
  bindNoticeMonthNav(document, renderGuardian);
  document.querySelectorAll('[data-kid]').forEach(b => b.onclick = async () => {
    ui.childId = +b.dataset.kid; renderGuardian(); registerViews();
  });
  bindAtestadoButtons(document);
  const gAdd = $('#gCtAdd');
  if (gAdd) gAdd.onclick = async () => {
    const name = $('#gCtName').value.trim(), phone = $('#gCtPhone').value.trim(),
      rel = $('#gCtRel').value.trim();
    if (name.length < 2) return toast('Informe o nome do contato.');
    if (digits(phone).length < 8) return toast('Informe um telefone válido com DDD.');
    gAdd.disabled = true;
    try {
      const r = await rpc('guardian_add_contact',
        { p_student_id: s.id, p_name: name, p_phone: phone, p_relationship: rel });
      if (!r?.ok) { gAdd.disabled = false; return toast(r?.error || 'Não consegui adicionar o contato.'); }
      await loadData(); renderGuardian();
      toast('Novo contato adicionado. A escola já vê. ✅');
    } catch (e) {
      gAdd.disabled = false;
      toast('Não consegui adicionar: ' + e.message + ' A escola precisa ativar a atualização (SQL).');
    }
  };
  document.querySelectorAll('[data-justify]').forEach(b => b.onclick = async () => {
    const id = b.dataset.justify;
    const file = $('#file-' + id)?.files?.[0] || null;
    let anexo = null, anexoErro = '';
    if (file) {
      try { anexo = await uploadAtestado(file); }
      catch (e) { anexoErro = e.message; }
    }
    const row = { student_id: s.id, kind: 'justificativa', ref_type: 'falta',
      ref_id: +id, ref_date: b.dataset.date, reason: $('#reason-' + id).value, message: $('#just-' + id).value };
    try {
      if (anexo) {
        try {
          await insert('guardian_events', [{ ...row, attachment_path: anexo.path, attachment_name: anexo.name }]);
        } catch {
          // Banco ainda sem as colunas do anexo: salva a justificativa sem ele.
          anexo = null; anexoErro = 'o banco ainda não foi atualizado para anexos';
          await insert('guardian_events', [row]);
        }
      } else {
        await insert('guardian_events', [row]);
      }
      await loadData(); renderGuardian();
      if (anexo) toast('Justificativa com documento enviada. ' + ATESTADO_ALERT);
      else if (file) toast('Justificativa enviada SEM o anexo: ' + anexoErro + ' Leve o documento à secretaria.');
      else toast('Justificativa enviada. A escola já vê.');
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll('[data-ack]').forEach(b => b.onclick = async () => {
    const [type, id, date] = b.dataset.ack.split(':');
    try {
      await insert('guardian_events', [{ student_id: s.id, kind: 'ciente', ref_type: type,
        ref_id: id ? +id : null, ref_date: date || null }]);
      await loadData(); renderGuardian(); toast('Ciência registrada.');
    } catch (e) { toast(e.message); }
  });
}

/* ---------- Sincronização simultânea (estilo planilha compartilhada) ----------
   1) Supabase Realtime (websocket, RLS vale) avisa na hora que algo
      mudou nas tabelas principais — precisa do SQL atualizar-realtime.sql
      para as tabelas entrarem na publicação.
   2) Polling curto (12s) + voltar à aba + voltar a internet garantem
      mesmo sem Realtime. Só lê dados: nenhuma chamada de login nova.
   Nunca apaga o que está sendo digitado: com modal aberto, segura a
   re-renderização e mostra "atualização disponível"; na tela principal,
   preserva valores/foco/seleção dos campos e a rolagem. */
const SYNC_TABLES = ['student_followups','pedagogical_alerts','attendance','warnings',
  'observations','guardian_events','notices','calendar_events','classes','enrollments',
  'special_class_students','protection_referrals','protection_updates',
  'pedagogical_followups','teacher_notices','teacher_notice_reads','active_search_records',
  'profiles','teacher_classes','units','settings','student_contacts','collective_justifications','class_notices',
  'school_occurrences','guardian_visits','internal_messages','contact_attempts',
  'safe_exits','response_tokens','teacher_mediations','leadership_meetings',
  'schedule_entries','teacher_absences','school_documents','message_templates'];
let lastUserActivityAt = 0;
['pointerdown','keydown','touchstart'].forEach(ev =>
  document.addEventListener(ev, () => { lastUserActivityAt = Date.now(); },
    { passive: true }));
const userInteracting = () => {
  const a = document.activeElement;
  return modalOpen()
    || !document.querySelector('#drawer')?.classList.contains('hidden')
    || (a && ['INPUT','TEXTAREA','SELECT'].includes(a.tagName))
    || Date.now() - lastUserActivityAt < 8000;
};
let syncTimer = null, syncBusy = false, syncPending = false, syncLastAt = 0,
    syncHash = '', syncWs = null, syncWsRetry = 0, syncWsBeat = null, syncDebounce = null,
    syncLastRefreshTry = 0;
function stateHash() {
  try {
    // Logs de acesso mudam sozinhos e não podem disparar re-render.
    const { accessLog, accessLogSchool, lgpdAcks, ...rest } = state || {};
    const txt = JSON.stringify(rest);
    let h = 0; for (let i = 0; i < txt.length; i++) h = (h * 31 + txt.charCodeAt(i)) | 0;
    return txt.length + ':' + h;
  } catch { return ''; }
}
function markSynced() { syncLastAt = Date.now(); syncHash = stateHash(); updateSyncBadge(); }
function syncBadgeEl() {
  let el = document.querySelector('#syncStatus');
  if (!el) {
    el = document.createElement('button');
    el.id = 'syncStatus'; el.type = 'button'; el.className = 'sync-status hidden';
    el.title = 'Toque para atualizar agora';
    el.onclick = () => { if (syncPending && !modalOpen()) applyPendingSync(); else syncNow(true); };
    document.body.appendChild(el);
  }
  return el;
}
function modalOpen() { return !document.querySelector('#modal')?.classList.contains('hidden'); }
function updateSyncBadge(extra) {
  const el = syncBadgeEl();
  if (!schoolSession && !guardianToken) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  // Texto estável, sem trocar a cada segundo (nada de piscar).
  const txt = extra || (syncPending
    ? '🔔 Atualização disponível — toque para ver'
    : '✓ Atualizado');
  if (el.textContent !== txt) el.textContent = txt;
}
// Preserva campos digitados, foco, chips marcados, detalhes abertos e rolagem.
function snapshotForm() {
  const snap = { values: {}, checks: {}, chips: [], details: [], scroll: window.scrollY,
                 focusId: document.activeElement?.id || '',
                 selStart: document.activeElement?.selectionStart ?? null,
                 selEnd: document.activeElement?.selectionEnd ?? null };
  document.querySelectorAll('#app input[id], #app textarea[id], #app select[id]').forEach(el => {
    if (el.type === 'checkbox' || el.type === 'radio') snap.checks[el.id] = el.checked;
    else if (el.type !== 'file' && el.type !== 'password') snap.values[el.id] = el.value;
  });
  document.querySelectorAll('#app .chip.on')
    .forEach(c => snap.chips.push(JSON.stringify(c.dataset) + '|' + c.textContent.trim()));
  document.querySelectorAll('#app details').forEach((d, i) => { if (d.open) snap.details.push(i); });
  return snap;
}
function restoreForm(snap) {
  if (!snap) return;
  Object.entries(snap.values).forEach(([id, v]) => { const el = document.getElementById(id); if (el) el.value = v; });
  Object.entries(snap.checks).forEach(([id, v]) => { const el = document.getElementById(id); if (el) el.checked = v; });
  document.querySelectorAll('#app .chip')
    .forEach(c => { if (snap.chips.includes(JSON.stringify(c.dataset) + '|' + c.textContent.trim()))
                      c.classList.add('on'); });
  document.querySelectorAll('#app details').forEach((d, i) => { if (snap.details.includes(i)) d.open = true; });
  window.scrollTo(0, snap.scroll || 0);
  if (snap.focusId) {
    const el = document.getElementById(snap.focusId);
    if (el) { el.focus({ preventScroll: true });
      try { el.setSelectionRange(snap.selStart, snap.selEnd); } catch {} }
  }
}
function renderCurrent() {
  if (!state) return;
  if (isProtecao()) renderProtection();
  else if (schoolSession) renderSchool();
  else if (guardianToken) renderGuardian();
}
function applyPendingSync() {
  if (!syncPending || modalOpen()) { updateSyncBadge(); return; }
  syncPending = false;
  const snap = snapshotForm();
  renderCurrent(); restoreForm(snap); updateSyncBadge();
}
async function syncNow(manual) {
  if (syncBusy || (!schoolSession && !guardianToken) || !state) return;
  if (document.hidden && !manual) return;
  syncBusy = true; updateSyncBadge();
  const before = syncHash;
  const chatBefore = new Set((Array.isArray(state.internalMessages) ? state.internalMessages : []).map(m => m.id));
  try {
    if (isProtecao()) await loadProtectionData(); else await loadData();
    const newChat = (Array.isArray(state.internalMessages) ? state.internalMessages : [])
      .filter(m => m.recipient_id === profile?.id && !m.read_at && !chatBefore.has(m.id));
    if (newChat.length && ui.view !== 'chat') {
      const from = (state.chatDirectory || state.profiles || []).find(p => p.id === newChat[0].sender_id);
      toast('💬 Nova mensagem no chat interno' + (from ? ' de ' + (from.name || from.email) : '') +
        ' — toque em Chat interno 🔴 para ler.');
    }
    const changed = stateHash() !== before;
    syncBusy = false;
    if (!changed && !manual) { updateSyncBadge(); return; }
    // Nunca re-renderizar por cima de quem está usando a tela:
    // segura a atualização e aplica quando a pessoa parar.
    if (!manual && userInteracting()) {
      syncPending = true; updateSyncBadge();
      setTimeout(() => { if (syncPending && !userInteracting()) applyPendingSync(); }, 9000);
      return;
    }
    if (modalOpen()) { syncPending = true; updateSyncBadge(); return; }
    const snap = snapshotForm();
    renderCurrent(); restoreForm(snap);
    syncPending = false; updateSyncBadge();
    if (manual) toast('Atualizado do banco.');
  } catch (e) {
    syncBusy = false;
    // Sessão vencida: tenta renovar no máximo a cada 5 min (sem rajada).
    if (/JWT|401|expired/i.test(String(e?.message || '')) && schoolSession &&
        Date.now() - syncLastRefreshTry > 5 * 60 * 1000) {
      syncLastRefreshTry = Date.now();
      if (await refreshSchool()) return syncNow(manual);
    }
    updateSyncBadge('⚠ Sem conexão — tentando de novo');
  }
}
function scheduleSync(ms) {
  clearTimeout(syncDebounce);
  syncDebounce = setTimeout(() => syncNow(false), ms ?? 600);
}
function connectRealtime() {
  if (!schoolSession?.access_token || !CFG.url || syncWs) return;
  try {
    const wsUrl = CFG.url.replace(/^http/, 'ws') +
      '/realtime/v1/websocket?apikey=' + encodeURIComponent(CFG.anon) + '&vsn=1.0.0';
    const ws = new WebSocket(wsUrl); syncWs = ws;
    let ref = 0;
    ws.onopen = () => {
      syncWsRetry = 0;
      (isProtecao() ? ['protection_referrals','protection_updates','referral_attachments'] : SYNC_TABLES).forEach(t => ws.send(JSON.stringify({
        topic: 'realtime:public:' + t, event: 'phx_join',
        payload: { config: { postgres_changes: [{ event: '*', schema: 'public', table: t }] },
                   access_token: schoolSession.access_token },
        ref: String(++ref) })));
      clearInterval(syncWsBeat);
      syncWsBeat = setInterval(() => {
        if (ws.readyState === 1) ws.send(JSON.stringify(
          { topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++ref) }));
      }, 25000);
    };
    ws.onmessage = ev => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.event === 'postgres_changes') scheduleSync(500);
      } catch {}
    };
    ws.onclose = () => {
      if (syncWs === ws) syncWs = null;
      clearInterval(syncWsBeat);
      if (schoolSession) {
        syncWsRetry = Math.min(syncWsRetry + 1, 5);
        setTimeout(connectRealtime, 3000 * syncWsRetry);
      }
    };
    ws.onerror = () => { try { ws.close(); } catch {} };
  } catch { syncWs = null; }
}
function startSync() {
  if (!syncTimer) syncTimer = setInterval(() => { updateSyncBadge(); syncNow(false); }, 12000);
  connectRealtime(); updateSyncBadge();
}
function stopSync() {
  clearInterval(syncTimer); syncTimer = null;
  clearTimeout(syncDebounce); clearInterval(syncWsBeat);
  if (syncWs) { const ws = syncWs; syncWs = null; try { ws.close(); } catch {} }
  syncPending = false; syncLastAt = 0; syncHash = '';
  document.querySelector('#syncStatus')?.classList.add('hidden');
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && (schoolSession || guardianToken)) scheduleSync(300);
});
window.addEventListener('online', () => scheduleSync(300));

/* ---------- Atualização automática (sem cache velho) ----------
   Depois que o zip novo é publicado no Netlify, o aparelho percebe a
   versão nova (version.json), avisa e atualiza limpando o cache.
   Publicar o zip e rodar o SQL continuam manuais (contas do Lil). */
async function checkForUpdate() {
  try {
    const res = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return;
    const v = (await res.json())?.version;
    if (!v || v === APP_VERSION || sessionStorage.getItem('ba_update_dismissed') === v) return;
    if (document.querySelector('#updateBanner')) return;
    const bar = document.createElement('div');
    bar.id = 'updateBanner'; bar.className = 'update-banner';
    bar.innerHTML = `<span>🔄 <b>Nova versão disponível</b> (${esc(v)}). Atualize para usar a versão mais nova.</span>
      <button id="btnDoUpdate">Atualizar agora</button>
      <button id="btnDismissUpdate" class="secondary">Depois</button>`;
    document.body.prepend(bar);
    $('#btnDismissUpdate').onclick = () => {
      sessionStorage.setItem('ba_update_dismissed', v); bar.remove();
    };
    $('#btnDoUpdate').onclick = async () => {
      try {
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map(r => r.update().catch(() => {})));
        }
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map(k => caches.delete(k)));
        }
      } catch {}
      location.reload();
    };
  } catch {}
}
setInterval(checkForUpdate, 5 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForUpdate(); });

/* ---------- Início ---------- */
async function render() {
  captureAuthHash();
  if (!CFG.url || !CFG.anon) return renderSetup();
  try {
    if (schoolSession) {
      try { await enterSchool(); }
      catch (e) {
        if (await refreshSchool()) await enterSchool();
        else { schoolSession = null; localStorage.removeItem('ba_school'); renderAccess(); }
      }
    } else if (guardianToken) {
      try { await enterGuardian(); }
      catch { guardianToken = ''; localStorage.removeItem('ba_guardian_token'); renderAccess(); }
    } else renderAccess();
  } catch (e) {
    $('#app').innerHTML = `<div class="card"><h2>Não consegui conectar ao banco</h2>
      <p>${esc(e.message)}</p><p class="muted">Confira a URL/chave do Supabase e se o schema.sql já foi executado.</p>
      <button onclick="renderSetup()">Revisar configuração</button></div>`;
  }
}
render();
