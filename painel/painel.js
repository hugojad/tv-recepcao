'use strict';
const DONO='hugojad',REPO='tv-recepcao',RAMO='main';
const API=`https://api.github.com/repos/${DONO}/${REPO}`;
const CRIAR_CHAVE='https://github.com/settings/personal-access-tokens/new?name=TV+Recepcao+B43&description=Painel+da+TV+da+recepcao&target_name='+DONO+'&expires_in=366&contents=write';
const DIAS=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'],ORDEM=[1,2,3,4,5,6,0];
const CORES=['#F58735','#7cc4e8','#8fd19e','#e8a0c4','#e6cf6a','#b7a6ee'];
const LIMITE=50*1024*1024,ITER=1000000;
const app=document.getElementById('app');

// A chave fica so na memoria desta aba: nunca em localStorage nem na URL.
let chave=null,E=null,sel='padrao',ocupado=false,urls={},arrastando=null,situacao='';

/* ---------- utilidades ---------- */
function h(tag,props,...filhos){
  const e=document.createElement(tag);
  for(const k in props||{}){
    const v=props[k];
    if(v==null||v===false)continue;
    if(k.startsWith('on'))e.addEventListener(k.slice(2),v);
    else if(k==='style')Object.assign(e.style,v);
    else if(k in e&&k!=='list'&&typeof v!=='string')e[k]=v;
    else e.setAttribute(k,v===true?'':v);
  }
  for(const f of filhos.flat())if(f!=null&&f!==false)e.append(f);
  return e;
}
const novoId=()=>Array.from(crypto.getRandomValues(new Uint8Array(4)),b=>b.toString(16).padStart(2,'0')).join('');
function recado(t,erro){
  const d=h('div',{class:erro?'e':''},t);document.getElementById('recados').append(d);
  setTimeout(()=>d.remove(),erro?9000:4500);
}
const b64=u=>{let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));return btoa(s);};
const deB64=s=>Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0));
const ate=m=>m===1440?'24:00':hora(m);
const hora=m=>String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const min=(t,fim)=>{const [a,b]=t.split(':').map(Number),m=a*60+b;return fim&&m===0?1440:m;};
const tam=n=>n>1048576?(n/1048576).toFixed(1).replace('.',',')+' MB':Math.ceil(n/1024)+' KB';
const slug=n=>n.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40)||'midia';

/* ---------- senha ---------- */
async function derivar(senha,sal,iter){
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(senha.normalize('NFC')),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:sal,iterations:iter},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function trancar(senha,token){
  const sal=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  const d=await crypto.subtle.encrypt({name:'AES-GCM',iv},await derivar(senha,sal,ITER),new TextEncoder().encode(token));
  return{v:1,iter:ITER,sal:b64(sal),iv:b64(iv),dados:b64(new Uint8Array(d))};
}
async function destrancar(senha,a){
  const d=await crypto.subtle.decrypt({name:'AES-GCM',iv:deB64(a.iv)},await derivar(senha,deB64(a.sal),a.iter),deB64(a.dados));
  return new TextDecoder().decode(d);
}
// O cofre cifrado e publico; por isso a senha precisa resistir a tentativas fora do ar.
function senhaFraca(s){
  if(s.length<14)return 'Use pelo menos 14 caracteres. Uma frase com 4 palavras sem relação funciona bem.';
  if(new Set(s.toLowerCase()).size<8)return 'A senha repete poucos caracteres. Varie mais.';
  if(/b43|hugo|recep|senha|agencia|agência|campo ?grande|12345|qwert|abcde/i.test(s))return 'Evite nomes da agência, seu nome e sequências: são os primeiros palpites.';
  return '';
}
function gerarSenha(){
  const a='abcdefghjkmnpqrstuvwxyz23456789',o=[];
  while(o.length<16){const b=crypto.getRandomValues(new Uint8Array(1))[0];if(b<a.length*8)o.push(a[b%a.length]);}
  return o.join('').replace(/(.{4})(?=.)/g,'$1-');
}

/* ---------- GitHub ---------- */
class Falha extends Error{constructor(m,s){super(m);this.status=s;}}
function gh(caminho,{metodo='GET',corpo,token=chave,progresso}={}){
  return new Promise((ok,nao)=>{
    const x=new XMLHttpRequest();
    x.open(metodo,API+caminho+(metodo==='GET'?(caminho.includes('?')?'&':'?')+'t='+Date.now():''));
    x.setRequestHeader('Accept','application/vnd.github+json');
    if(token)x.setRequestHeader('Authorization','Bearer '+token);
    if(progresso)x.upload.onprogress=e=>e.lengthComputable&&progresso(e.loaded/e.total);
    x.onload=()=>{
      let d=null;try{d=JSON.parse(x.responseText);}catch{}
      if(x.status>=200&&x.status<300)return ok(d);
      const m={401:'A chave do GitHub venceu ou foi apagada. Gere uma nova em "Trocar chave".',403:'O GitHub recusou: a chave não tem permissão neste repositório, ou houve acessos demais. Tente em alguns minutos.',404:'Não encontrado no GitHub. Confira se a chave tem acesso ao repositório '+REPO+'.',413:'Arquivo grande demais para o GitHub.'}[x.status];
      nao(new Falha(m||`O GitHub respondeu com erro ${x.status}${d&&d.message?': '+d.message:''}.`,x.status));
    };
    x.onerror=()=>nao(new Falha('Sem conexão com o GitHub. Verifique a internet.',0));
    x.send(corpo?JSON.stringify(corpo):null);
  });
}
const textoB64=t=>b64(new TextEncoder().encode(t));
async function lerArvore(){
  const ref=await gh(`/git/ref/heads/${RAMO}`),cab=ref.object.sha;
  const com=await gh(`/git/commits/${cab}`);
  const arv=await gh(`/git/trees/${com.tree.sha}?recursive=1`);
  return{cab,base:com.tree.sha,arquivos:arv.tree.filter(a=>a.type==='blob')};
}
async function lerBlob(sha){return new TextDecoder().decode(deB64((await gh(`/git/blobs/${sha}`)).content));}
async function gravar(mudancas,mensagem,conferir){
  for(let t=0;;t++){
    const a=await lerArvore();
    if(conferir)conferir(a);
    const tem=new Set(a.arquivos.map(f=>f.path));
    const tree=mudancas.filter(m=>m.sha||m.content!=null||tem.has(m.path)).map(m=>({path:m.path,mode:'100644',type:'blob',...(m.content!=null?{content:m.content}:{sha:m.sha||null})}));
    const nova=await gh('/git/trees',{metodo:'POST',corpo:{base_tree:a.base,tree}});
    const c=await gh('/git/commits',{metodo:'POST',corpo:{message:mensagem,tree:nova.sha,parents:[a.cab]}});
    try{await gh(`/git/refs/heads/${RAMO}`,{metodo:'PATCH',corpo:{sha:c.sha,force:false}});return;}
    catch(e){if(t>=2||![409,422].includes(e.status))throw e;}
  }
}

/* ---------- entrada ---------- */
async function buscarCofre(){
  try{const r=await gh(`/contents/acesso.json?ref=${RAMO}`,{token:null});return JSON.parse(new TextDecoder().decode(deB64(r.content)));}
  catch(e){
    if(e.status===404)return null;
    const r=await fetch('../acesso.json?t='+Date.now());
    if(r.ok)return r.json();
    throw e;
  }
}
async function telaEntrar(aviso){
  chave=null;E=null;
  app.replaceChildren(h('div',{class:'entrada'},h('p',{class:'mudo'},'Carregando...')));
  let cofre;
  try{cofre=await buscarCofre();}catch(e){
    app.replaceChildren(h('div',{class:'entrada'},h('h1',{},'Painel da TV'),h('p',{class:'erro'},e.message),h('button',{onclick:()=>telaEntrar()},'Tentar de novo')));return;
  }
  if(!cofre)return telaConfigurar();
  const senha=h('input',{type:'password',autocomplete:'current-password',required:true,id:'senha'}),erro=h('p',{class:'erro',role:'alert'},aviso||''),bt=h('button',{class:'p',type:'submit'},'Entrar');
  app.replaceChildren(h('div',{class:'entrada'},h('h1',{},'Painel da TV da recepção'),
    h('form',{onsubmit:async e=>{
      e.preventDefault();erro.textContent='';bt.disabled=true;bt.textContent='Abrindo...';
      try{
        let t;try{t=await destrancar(senha.value,cofre);}catch{throw new Falha('Senha incorreta.');}
        chave=t;await carregar();
      }catch(x){chave=null;erro.textContent=x.message;bt.disabled=false;bt.textContent='Entrar';senha.select();}
    }},h('label',{class:'c'},'Senha',senha),bt,erro),
    h('p',{class:'mudo'},'Esqueceu a senha ou a chave venceu? ',h('a',{href:'#',onclick:e=>{e.preventDefault();telaConfigurar(true);}},'Configurar o acesso de novo'))));
  senha.focus();
}
function camposSenha(){
  const s1=h('input',{type:'password',autocomplete:'new-password',required:true}),s2=h('input',{type:'password',autocomplete:'new-password',required:true}),mostra=h('p',{class:'mudo'});
  const bloco=[h('label',{class:'c'},'Senha do painel (mínimo 14 caracteres)',s1),h('label',{class:'c'},'Repita a senha',s2),
    h('div',{class:'lin'},h('button',{type:'button',onclick:()=>{const g=gerarSenha();s1.value=s2.value=g;mostra.textContent='Anote agora: '+g;}},'Gerar senha forte'),mostra)];
  return{bloco,ler(){const f=senhaFraca(s1.value);if(f)throw new Falha(f);if(s1.value!==s2.value)throw new Falha('As duas senhas não são iguais.');return s1.value;}};
}
async function conferirChave(t){
  if(!/^github_pat_\w{40,}$/.test(t))throw new Falha('A chave deve começar com "github_pat_". Copie de novo na página do GitHub.');
  const r=await gh('',{token:t});
  if(!r.permissions||!r.permissions.push)throw new Falha('A chave não pode gravar neste repositório. Confira o passo 3.');
}
function passosChave(){
  return h('ol',{},
    h('li',{},h('a',{href:CRIAR_CHAVE,target:'_blank',rel:'noopener'},'Abra a página da chave no GitHub'),'. Ela já vem preenchida.'),
    h('li',{},'Em "Repository access", marque "Only select repositories" e escolha só ',h('b',{},REPO),'.'),
    h('li',{},'Em "Permissions", confira se "Contents" está como "Read and write".'),
    h('li',{},'Clique em "Generate token", copie a chave e cole aqui embaixo.'));
}
function telaConfigurar(denovo){
  const t=h('input',{type:'password',autocomplete:'off',required:true,placeholder:'github_pat_...'}),cs=camposSenha(),erro=h('p',{class:'erro',role:'alert'}),bt=h('button',{class:'p',type:'submit'},'Salvar e entrar');
  app.replaceChildren(h('div',{class:'entrada'},h('h1',{},denovo?'Configurar o acesso de novo':'Primeiro acesso'),
    h('p',{class:'mudo'},'A chave autoriza o painel a gravar no repositório da TV. Você faz isto uma vez; depois entra só com a senha, em qualquer aparelho.'),
    passosChave(),
    h('form',{onsubmit:async e=>{
      e.preventDefault();erro.textContent='';
      try{
        const senha=cs.ler();bt.disabled=true;bt.textContent='Conferindo...';
        const tk=t.value.trim();await conferirChave(tk);chave=tk;
        await gravar([{path:'acesso.json',content:JSON.stringify(await trancar(senha,tk))+'\n'}],'Painel: atualiza o acesso');
        await carregar();recado('Acesso criado. Guarde a senha em lugar seguro.');
      }catch(x){chave=null;erro.textContent=x.message;bt.disabled=false;bt.textContent='Salvar e entrar';}
    }},h('label',{class:'c'},'Chave do GitHub',t),...cs.bloco,bt,erro),
    h('p',{class:'mudo'},'Não cole a chave em conversas nem envie para ninguém. Ela é guardada cifrada pela sua senha.'),
    denovo&&h('button',{onclick:()=>telaEntrar()},'Voltar')));
}

/* ---------- dados ---------- */
function tipoDe(n){
  const e=(n.match(/\.([a-z0-9]+)$/i)||[])[1]?.toLowerCase();
  return /^(jpe?g|png|gif|webp|svg)$/.test(e)?'imagem':/^(mp4|webm|m4v)$/.test(e)?'video':/^html?$/.test(e)?'html':null;
}
async function carregar(){
  const a=await lerArvore(),f=a.arquivos.find(x=>x.path==='grade.json');
  let g=f?JSON.parse(await lerBlob(f.sha)):{};
  const porCaminho=new Map(a.arquivos.map(x=>[x.path,x]));
  const midias=(g.midias||[]).filter(m=>porCaminho.has(m.arquivo));
  // Arquivos enviados direto pelo GitHub tambem aparecem na biblioteca.
  for(const x of a.arquivos){
    const p=x.path.split('/');
    if(p[0]!=='midia'||p.length>3||p.some(s=>/^[_.]/.test(s))||(p.length===3&&p[2]!=='index.html'))continue;
    const tipo=tipoDe(x.path);
    if(tipo&&!midias.some(m=>m.arquivo===x.path))midias.push({id:novoId(),arquivo:x.path,nome:(p.length===3?p[1]:p[1].replace(/\.\w+$/,'')),tipo});
  }
  for(const m of midias){m.v=porCaminho.get(m.arquivo).sha.slice(0,10);m.bytes=porCaminho.get(m.arquivo).size;}
  const ids=new Set(midias.map(m=>m.id)),limpa=l=>(l||[]).filter(i=>ids.has(i.midia));
  E={midias,padrao:limpa(g.padrao),programacoes:(g.programacoes||[]).map(p=>({...p,itens:limpa(p.itens)})),
    config:{segundos_imagem:10,segundos_animacao:20,transicao_segundos:1,ajuste:'inteira',som_nos_videos:false,...g.config},
    gradeSha:f?f.sha:null,arvore:a.arquivos.map(x=>x.path),envios:[],apagar:[],subindo:[],mudou:false};
  if(sel!=='padrao'&&!E.programacoes.some(p=>p.id===sel))sel='padrao';
  situacao='';desenhar(true);
}
const midia=id=>E.midias.find(m=>m.id===id);
const prog=()=>sel==='padrao'?null:E.programacoes.find(p=>p.id===sel);
const itens=()=>prog()?prog().itens:E.padrao;
function mudar(){E.mudou=true;situacao='';desenhar();}
function conflitos(){
  const c=new Set();
  E.programacoes.forEach((p,i)=>E.programacoes.slice(i+1).forEach(q=>{
    if(p.dias.some(d=>q.dias.includes(d))&&p.ini<q.fim&&q.ini<p.fim){c.add(p.id);c.add(q.id);}
  }));
  return c;
}
function problemas(){
  const r=[];
  if(conflitos().size)r.push('Há programações no mesmo dia e horário (contorno vermelho). Ajuste antes de publicar.');
  for(const p of E.programacoes){
    if(!p.dias.length)r.push(`"${p.nome}": escolha pelo menos um dia.`);
    if(p.fim<=p.ini)r.push(`"${p.nome}": o fim precisa ser depois do início. Para virar a noite, crie duas programações.`);
  }
  return r;
}

/* ---------- envio de arquivos ---------- */
async function reduzir(arq){
  // Foto grande demais trava navegador de TV; 1920 px ja preenche a tela.
  if(!/^image\/(jpeg|png|webp)$/.test(arq.type))return arq;
  const bm=await createImageBitmap(arq),k=Math.min(1,1920/Math.max(bm.width,bm.height));
  if(k===1){bm.close();return arq;}
  const c=h('canvas',{});c.width=Math.round(bm.width*k);c.height=Math.round(bm.height*k);
  c.getContext('2d').drawImage(bm,0,0,c.width,c.height);bm.close();
  return await new Promise(ok=>c.toBlob(b=>ok(b||arq),arq.type,.9));
}
function testarVideo(url){
  return new Promise((ok,nao)=>{
    const v=document.createElement('video');v.muted=true;v.preload='metadata';
    const t=setTimeout(()=>nao(new Falha('não foi possível ler o vídeo')),20000);
    v.onloadedmetadata=()=>{clearTimeout(t);v.videoWidth?ok(Math.ceil(v.duration)||0):nao(new Falha('vídeo em formato que a TV não toca. Exporte em MP4 (H.264)'));};
    v.onerror=()=>{clearTimeout(t);nao(new Falha('vídeo em formato que o navegador não toca. Exporte em MP4 (H.264)'));};
    v.src=url;
  });
}
async function abrirZip(arq){
  const u=new Uint8Array(await arq.arrayBuffer()),d=new DataView(u.buffer);
  let f=u.length-22;while(f>=0&&d.getUint32(f,true)!==0x06054b50)f--;
  if(f<0)throw new Falha('o ZIP está corrompido');
  const n=d.getUint16(f+10,true),lista=[];let p=d.getUint32(f+16,true),total=0;
  if(n>400)throw new Falha('o ZIP tem arquivos demais (máximo 400)');
  for(let i=0;i<n;i++){
    const met=d.getUint16(p+10,true),tc=d.getUint32(p+20,true),tr=d.getUint32(p+24,true),ln=d.getUint16(p+28,true),off=d.getUint32(p+42,true);
    const nome=new TextDecoder().decode(u.subarray(p+46,p+46+ln)).replace(/\\/g,'/');
    p+=46+ln+d.getUint16(p+30,true)+d.getUint16(p+32,true);
    if(nome.endsWith('/')||/(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db)/.test(nome))continue;
    if(nome.startsWith('/')||nome.split('/').includes('..'))throw new Falha('o ZIP tem caminhos inválidos');
    total+=tr;if(total>LIMITE)throw new Falha('o conteúdo do ZIP passa de '+tam(LIMITE));
    const ini=off+30+d.getUint16(off+26,true)+d.getUint16(off+28,true),bruto=u.subarray(ini,ini+tc);
    if(met!==0&&met!==8)throw new Falha('o ZIP usa uma compressão não suportada');
    const blob=met?await new Response(new Blob([bruto]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob():new Blob([bruto]);
    lista.push({nome,blob});
  }
  if(!lista.length)throw new Falha('o ZIP está vazio');
  const raiz=lista[0].nome.split('/')[0]+'/';
  if(lista.every(x=>x.nome.startsWith(raiz)))lista.forEach(x=>x.nome=x.nome.slice(raiz.length));
  if(!lista.some(x=>x.nome==='index.html')){
    const hs=lista.filter(x=>/^[^/]+\.html?$/i.test(x.nome));
    if(hs.length!==1)throw new Falha('o ZIP precisa ter um arquivo index.html na pasta principal');
    hs[0].nome='index.html';
  }
  const ruim=lista.find(x=>x.nome.split('/').some(s=>/^[_.]/.test(s)));
  if(ruim)throw new Falha(`renomeie "${ruim.nome}": o GitHub ignora nomes que começam com _ ou ponto`);
  return lista;
}
async function subirBlob(blob,progresso){
  const r=await gh('/git/blobs',{metodo:'POST',corpo:{content:b64(new Uint8Array(await blob.arrayBuffer())),encoding:'base64'},progresso});
  return r.sha;
}
async function enviar(lista){
  const estado=E;
  for(const arq of [...lista]){
    const nome=arq.name.replace(/\.\w+$/,''),zip=/\.zip$/i.test(arq.name),tipo=zip?'html':tipoDe(arq.name);
    if(!tipo){recado(`"${arq.name}": formato não aceito. Use JPG, PNG, GIF, WEBP, SVG, MP4, WEBM, HTML ou ZIP.`,true);continue;}
    if(arq.size>LIMITE){recado(`"${arq.name}" tem ${tam(arq.size)}. O máximo é ${tam(LIMITE)}: exporte em 1080p com qualidade menor.`,true);continue;}
    const s={nome,pct:0};estado.subindo.push(s);desenhar();
    try{
      const id=novoId(),m={id,nome,tipo};
      if(zip){
        const fs=await abrirZip(arq),pasta=`midia/${slug(nome)}-${id}`;let n=0;
        const novos=[];
        for(const f of fs){novos.push({path:`${pasta}/${f.nome}`,sha:await subirBlob(f.blob)});s.pct=++n/fs.length;barra(s);}
        m.arquivo=pasta+'/index.html';m.v=novos.find(x=>x.path===m.arquivo).sha.slice(0,10);m.bytes=arq.size;estado.envios.push(...novos);
      }else{
        const blob=tipo==='imagem'?await reduzir(arq):arq,url=URL.createObjectURL(blob);
        if(tipo==='video')m.duracao=await testarVideo(url);
        const sha=await subirBlob(blob,p=>{s.pct=p;barra(s);});
        m.arquivo=`midia/${slug(nome)}-${id}.${arq.name.split('.').pop().toLowerCase()}`;m.v=sha.slice(0,10);m.bytes=blob.size;
        urls[m.arquivo]=url;estado.envios.push({path:m.arquivo,sha});
      }
      estado.midias.unshift(m);estado.mudou=true;situacao='';
    }catch(e){recado(`"${arq.name}": ${e.message}`,true);}
    estado.subindo.splice(estado.subindo.indexOf(s),1);
    if(E===estado)desenhar();
  }
}
function barra(s){if(s.el)s.el.style.width=Math.round(s.pct*100)+'%';}

/* ---------- publicar ---------- */
async function publicar(forcar){
  if(problemas().length||E.subindo.length||ocupado)return;
  ocupado=true;situacao='Publicando...';desenhar();
  const marca=novoId()+novoId();
  const g={versao:1,publicado:marca,config:E.config,midias:E.midias.map(({id,arquivo,nome,tipo,duracao,v})=>({id,arquivo,nome,tipo,...(duracao?{duracao}:{}),v})),padrao:E.padrao,programacoes:E.programacoes};
  const texto=JSON.stringify(g,null,1)+'\n';
  try{
    const apagar=new Set(E.apagar);
    await gravar([...E.envios.filter(x=>!apagar.has(x.path)),...E.apagar.map(path=>({path})),{path:'grade.json',content:texto}],'Painel: atualiza a grade da TV',a=>{
      const f=a.arquivos.find(x=>x.path==='grade.json');
      if(!forcar&&(f?f.sha:null)!==E.gradeSha)throw new Falha('conflito',-1);
    });
    ocupado=false;
    const depois=await lerArvore(),apagados=new Set(E.apagar);
    E.gradeSha=depois.arquivos.find(x=>x.path==='grade.json').sha;E.arvore=depois.arquivos.map(x=>x.path);
    E.envios=[];E.apagar=E.apagar.filter(p=>!apagados.has(p));E.mudou=false;
    situacao='Enviado. Chegando à TV...';desenhar();aguardar(marca);
  }catch(e){
    ocupado=false;situacao='';desenhar();
    if(e.status===-1)perguntar('A grade mudou em outro lugar','Alguém publicou depois que você abriu o painel. Publicar agora substitui a grade dessa pessoa pela sua.','Publicar a minha',()=>publicar(true));
    else recado(e.message,true);
  }
}
async function aguardar(marca){
  for(let i=0;i<60;i++){
    await new Promise(r=>setTimeout(r,6000));
    if(!E||E.mudou||ocupado)return;
    try{const g=await(await fetch('../grade.json?t='+Date.now())).json();if(g.publicado===marca){situacao='No ar. A TV atualiza em até 1 minuto.';desenhar();return;}}catch{}
  }
  if(E&&!E.mudou){situacao='O GitHub está demorando para publicar. Confira em alguns minutos.';desenhar();}
}

/* ---------- janelas ---------- */
function janela(classe,...f){
  const d=h('dialog',{class:classe||null,onclose:()=>d.remove()},...f);document.body.append(d);d.showModal();return d;
}
function perguntar(titulo,texto,sim,acao){
  const d=janela('',h('div',{class:'cx'},h('h2',{},titulo),h('p',{},texto),h('div',{class:'lin'},h('div',{class:'esp'}),h('button',{onclick:()=>d.close()},'Cancelar'),h('button',{class:'p',onclick:()=>{d.close();acao();}},sim))));
}
function visual(m,mini){
  const u=urls[m.arquivo]||'../'+m.arquivo.split('/').map(encodeURIComponent).join('/')+'?v='+m.v;
  if(m.tipo==='imagem')return h('img',{src:u,alt:'',loading:'lazy'});
  if(m.tipo==='video')return h('video',{src:u+(mini?'#t=0.5':''),muted:true,preload:'metadata',playsinline:true,...(mini?{}:{controls:true,autoplay:true})});
  if(!E.arvore.includes(m.arquivo))return h('span',{class:'mudo',style:{display:'grid',placeItems:'center'}},'Animação');
  // Animacao de terceiros roda isolada, sem acesso ao painel.
  return h('iframe',{src:u,sandbox:'allow-scripts',loading:'lazy',title:m.nome,tabindex:mini?'-1':null});
}
function verMidia(m){
  const d=janela('g',h('div',{class:'cx'},h('div',{class:'lin'},h('h2',{class:'esp'},m.nome),h('button',{onclick:()=>d.close()},'Fechar')),h('div',{class:'ver'},visual(m)),
    m.tipo==='html'&&!E.arvore.includes(m.arquivo)&&h('p',{class:'mudo'},'A prévia de animações aparece depois de publicar.')));
}
const miniatura=m=>h('button',{class:'mini',title:'Ver '+m.nome,'aria-label':'Ver '+m.nome,onclick:()=>verMidia(m)},visual(m,true));
function ajustes(){
  const c=E.config,n=(k,r,min)=>h('label',{class:'c'},r,h('input',{type:'number',min:String(min),max:'3600',step:min?'1':'0.5',value:String(c[k]),name:k,required:true}));
  const f=h('form',{onsubmit:e=>{e.preventDefault();const v=new FormData(f);
      for(const k of ['segundos_imagem','segundos_animacao','transicao_segundos'])c[k]=+v.get(k);
      c.ajuste=v.get('ajuste');c.som_nos_videos=!!v.get('som');d.close();mudar();}},
    h('h2',{},'Ajustes da TV'),n('segundos_imagem','Tempo padrão das imagens (segundos)',1),n('segundos_animacao','Tempo padrão das animações (segundos)',1),n('transicao_segundos','Duração da transição (segundos)',0),
    h('label',{class:'c'},'Quando a arte não é 16:9',h('select',{name:'ajuste'},h('option',{value:'inteira',selected:c.ajuste!=='preencher'},'Mostrar inteira'),h('option',{value:'preencher',selected:c.ajuste==='preencher'},'Preencher a tela (pode cortar)'))),
    h('label',{class:'lin'},h('input',{type:'checkbox',name:'som',checked:c.som_nos_videos}),'Tocar vídeos com som, se o navegador da TV permitir'),
    h('div',{class:'lin'},h('button',{type:'button',onclick:()=>{d.close();trocarAcesso();}},'Trocar senha ou chave'),h('div',{class:'esp'}),h('button',{type:'button',onclick:()=>d.close()},'Cancelar'),h('button',{class:'p'},'Aplicar')));
  const d=janela('',f);
}
function trocarAcesso(){
  const t=h('input',{type:'password',autocomplete:'off',placeholder:'Deixe vazio para manter a atual'}),cs=camposSenha(),erro=h('p',{class:'erro',role:'alert'}),bt=h('button',{class:'p'},'Salvar');
  const d=janela('',h('form',{onsubmit:async e=>{e.preventDefault();erro.textContent='';
    try{const s=cs.ler();bt.disabled=true;const tk=t.value.trim()||chave;if(t.value.trim())await conferirChave(tk);
      const cofre=JSON.stringify(await trancar(s,tk))+'\n';chave=tk;await gravar([{path:'acesso.json',content:cofre}],'Painel: atualiza o acesso');d.close();recado('Acesso atualizado.');}
    catch(x){erro.textContent=x.message;bt.disabled=false;}}},
    h('h2',{},'Trocar senha ou chave'),h('p',{class:'mudo'},'Se alguém descobriu a senha, gere também uma chave nova e apague a antiga no GitHub: só trocar a senha não basta.'),
    h('p',{},h('a',{href:CRIAR_CHAVE,target:'_blank',rel:'noopener'},'Gerar chave nova'),' · ',h('a',{href:'https://github.com/settings/personal-access-tokens',target:'_blank',rel:'noopener'},'Ver e apagar chaves')),
    h('label',{class:'c'},'Chave nova (opcional)',t),...cs.bloco,erro,h('div',{class:'lin'},h('div',{class:'esp'}),h('button',{type:'button',onclick:()=>d.close()},'Cancelar'),bt)));
}

/* ---------- tela principal ---------- */
function adicionar(id,pos){
  const m=midia(id),l=itens();if(!m)return;
  l.splice(pos??l.length,0,{id:novoId(),midia:id,segundos:m.tipo==='video'?0:m.tipo==='html'?E.config.segundos_animacao:E.config.segundos_imagem});mudar();
}
function apagarMidia(m){
  const usos=[E.padrao,...E.programacoes.map(p=>p.itens)].filter(l=>l.some(i=>i.midia===m.id)).length;
  perguntar('Apagar mídia',`"${m.nome}" sai da biblioteca${usos?` e de ${usos} programação(ões)`:''}. A mudança vale quando você publicar.`,'Apagar',()=>{
    const pasta=m.arquivo.endsWith('/index.html')?m.arquivo.slice(0,-10):null;
    const meus=p=>pasta?p.startsWith(pasta):p===m.arquivo;
    E.envios=E.envios.filter(x=>!meus(x.path));E.apagar.push(...E.arvore.filter(meus));
    E.midias=E.midias.filter(x=>x!==m);
    E.padrao=E.padrao.filter(i=>i.midia!==m.id);E.programacoes.forEach(p=>p.itens=p.itens.filter(i=>i.midia!==m.id));mudar();
  });
}
function novaProg(dias,ini,fim,copia){
  const p={id:novoId(),nome:copia?copia.nome+' (cópia)':'Programação '+(E.programacoes.length+1),cor:CORES.find(c=>!E.programacoes.some(p=>p.cor===c))||CORES[E.programacoes.length%CORES.length],dias,ini,fim,itens:copia?copia.itens.map(i=>({...i,id:novoId()})):[]};
  E.programacoes.push(p);sel=p.id;mudar();
}
function biblioteca(){
  const arq=h('input',{type:'file',multiple:true,hidden:true,id:'arquivos',accept:'.jpg,.jpeg,.png,.gif,.webp,.svg,.mp4,.m4v,.webm,.html,.htm,.zip',onchange:e=>{enviar(e.target.files);}});
  const z=h('div',{class:'solta',ondragover:e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();z.classList.add('sobre');}},ondragleave:()=>z.classList.remove('sobre'),
    ondrop:e=>{e.preventDefault();z.classList.remove('sobre');if(e.dataTransfer.files.length)enviar(e.dataTransfer.files);}},
    h('button',{class:'p',onclick:()=>arq.click()},'Enviar arquivos'),h('p',{class:'mudo'},'ou arraste para cá. Imagem, vídeo MP4, GIF, HTML ou ZIP de animação, até 50 MB.'),arq);
  return h('section',{class:'bib'},h('h2',{},'Mídias'),z,
    h('div',{class:'midias'},E.subindo.map(s=>h('div',{class:'md'},h('div',{class:'mini'}),h('div',{},h('div',{class:'nome'},s.nome),h('div',{class:'barra'},s.el=h('i',{style:{width:Math.round(s.pct*100)+'%'}}))))),
      E.midias.map(m=>h('div',{class:'md',draggable:'true',ondragstart:e=>{arrastando={midia:m.id};e.dataTransfer.setData('text/plain',m.nome);},ondragend:()=>arrastando=null},
        miniatura(m),h('div',{style:{minWidth:0}},h('div',{class:'nome',title:m.nome},m.nome),h('div',{class:'mudo'},{imagem:'Imagem',video:'Vídeo',html:'Animação'}[m.tipo]+(m.duracao?`, ${m.duracao}s`:'')+(m.bytes?`, ${tam(m.bytes)}`:''))),
        h('div',{class:'lin',style:{gap:'4px',flexWrap:'nowrap'}},h('button',{class:'i',title:'Colocar na programação aberta','aria-label':`Colocar ${m.nome} na programação aberta`,onclick:()=>adicionar(m.id)},'+'),h('button',{class:'i x',title:'Apagar','aria-label':'Apagar '+m.nome,onclick:()=>apagarMidia(m)},'×')))),
      !E.midias.length&&!E.subindo.length&&h('p',{class:'vazio'},'Nenhuma mídia ainda.')));
}
const PX=32/60;
function semana(){
  const conf=conflitos(),ag=new Date(),mAg=ag.getHours()*60+ag.getMinutes();
  const cols=ORDEM.map(d=>{
    const col=h('div',{class:'col','data-dia':String(d)});
    const y=e=>Math.max(0,Math.min(1440,Math.round((e.clientY-col.getBoundingClientRect().top)/PX/30)*30));
    col.addEventListener('pointerdown',e=>{
      if(e.target!==col||e.button||e.pointerType!=='mouse')return;
      const y0=Math.min(1410,y(e)),nv=h('div',{class:'bl novo'});col.append(nv);col.setPointerCapture(e.pointerId);
      let a=y0,b=y0+30;
      const pinta=()=>{nv.style.top=a*PX+'px';nv.style.height=(b-a)*PX+'px';nv.textContent=hora(a)+' às '+ate(b);};pinta();
      col.onpointermove=m=>{const v=y(m);a=Math.min(y0,v);b=Math.max(y0+30,v);pinta();};
      col.onpointerup=col.onpointercancel=ev=>{col.onpointermove=col.onpointerup=col.onpointercancel=null;nv.remove();if(ev.type==='pointerup')novaProg([d],a,b-a>30?b:Math.min(1440,a+60));};
    });
    for(const p of E.programacoes)if(p.dias.includes(d)&&p.fim>p.ini)col.append(h('button',{class:'bl'+(p.id===sel?' sel':'')+(conf.has(p.id)?' conf':''),title:`${p.nome}, ${hora(p.ini)} às ${ate(p.fim)}`,style:{top:p.ini*PX+1+'px',height:(p.fim-p.ini)*PX-2+'px',background:p.cor},onclick:()=>{sel=p.id;desenhar();}},p.nome,h('small',{},hora(p.ini)+' às '+ate(p.fim))));
    if(d===ag.getDay())col.append(h('div',{class:'agora',style:{top:mAg*PX+'px'}}));
    return col;
  });
  return h('section',{style:{display:'grid',gap:'12px',minWidth:0}},h('div',{class:'lin'},h('h2',{},'Grade da semana'),h('div',{class:'esp'}),h('button',{onclick:()=>novaProg([1,2,3,4,5],480,720)},'Nova programação')),
    h('p',{class:'mudo'},'Arraste num dia para marcar um horário. Nos espaços vazios, a TV passa a programação padrão.'),
    h('div',{class:'sem',id:'sem'},h('div',{class:'dias'},h('div'),ORDEM.map(d=>h('div',{class:d===ag.getDay()?'hoje':''},DIAS[d]))),
      h('div',{class:'gr'},h('div',{class:'hs'},Array.from({length:23},(_,i)=>h('span',{style:{top:(i+1)*32+'px'}},String(i+1).padStart(2,'0')+'h'))),cols)));
}
function editor(){
  const p=prog(),l=itens();
  const abas=h('div',{class:'abas'},[{id:'padrao',nome:'Padrão',cor:'#77777d'},...E.programacoes].map(x=>h('button',{'aria-pressed':String(x.id===sel),onclick:()=>{sel=x.id;desenhar();}},h('i',{style:{background:x.cor}}),x.nome)));
  const mover=(i,n)=>{if(n<0||n>=l.length)return;l.splice(n,0,l.splice(i,1)[0]);mudar();};
  const soltar=(e,pos)=>{
    if(!arrastando)return;e.preventDefault();e.stopPropagation();const a=arrastando;arrastando=null;
    if(a.midia)return adicionar(a.midia,pos);
    const i=l.findIndex(x=>x.id===a.item);if(i<0)return;
    const x=l.splice(i,1)[0];l.splice(pos>i?pos-1:pos,0,x);mudar();
  };
  const seq=h('div',{class:'seq',ondragover:e=>{if(arrastando){e.preventDefault();seq.classList.add('sobre');}},ondragleave:()=>seq.classList.remove('sobre'),ondrop:e=>soltar(e,l.length)},
    l.map((it,i)=>{
      const m=midia(it.midia),video=m.tipo==='video',datas=it.de||it.ate||it.abrir;
      const el=h('div',{class:'it',draggable:'true',ondragstart:e=>{if(e.target!==el)return;arrastando={item:it.id};e.dataTransfer.setData('text/plain',m.nome);},ondragend:()=>arrastando=null,
        ondragover:e=>{if(arrastando){e.preventDefault();el.classList.add('alvo');}},ondragleave:()=>el.classList.remove('alvo'),ondrop:e=>soltar(e,i)},
        h('span',{class:'n mudo'},String(i+1)),miniatura(m),h('div',{class:'nome',title:m.nome},m.nome),
        h('label',{class:'c tempo'},'Segundos',h('input',{type:'number',min:video?'0':'1',max:'3600',value:it.segundos?String(it.segundos):'',placeholder:video?'Inteiro':'',onchange:e=>{const v=Math.round(+e.target.value);it.segundos=v>0?Math.min(v,3600):video?0:10;mudar();}})),
        h('button',{onclick:()=>{if(datas){delete it.de;delete it.ate;delete it.abrir;mudar();}else{Object.defineProperty(it,'abrir',{value:true,configurable:true,enumerable:false,writable:true});desenhar();}}},datas?'Sem datas':'Datas'),
        h('div',{class:'lin acoes',style:{gap:'4px',flexWrap:'nowrap'}},h('button',{class:'i','aria-label':'Subir '+m.nome,disabled:!i,onclick:()=>mover(i,i-1)},'↑'),h('button',{class:'i','aria-label':'Descer '+m.nome,disabled:i===l.length-1,onclick:()=>mover(i,i+1)},'↓'),h('button',{class:'i x','aria-label':'Tirar '+m.nome,onclick:()=>{l.splice(i,1);mudar();}},'×')),
        datas&&h('div',{class:'datas'},h('label',{class:'c'},'A partir de',h('input',{type:'date',value:it.de||'',onchange:e=>{e.target.value?it.de=e.target.value:delete it.de;mudar();}})),h('label',{class:'c'},'Até (inclusive)',h('input',{type:'date',value:it.ate||'',onchange:e=>{e.target.value?it.ate=e.target.value:delete it.ate;mudar();}}))));
      return el;
    }),
    !l.length&&h('p',{class:'vazio'},p?'Arraste mídias para cá ou use o +. Enquanto estiver vazia, a TV passa a padrão neste horário.':'Arraste mídias para cá ou use o +.'));
  const total=l.reduce((s,i)=>s+(i.segundos||midia(i.midia).duracao||0),0);
  return h('section',{class:'prog'},h('h2',{},'Programações'),abas,
    p?h('div',{style:{display:'grid',gap:'12px'}},
      h('div',{class:'campos'},h('label',{class:'c'},'Nome',h('input',{value:p.nome,maxlength:'40',onchange:e=>{p.nome=e.target.value.trim()||'Sem nome';mudar();}})),
        h('label',{class:'c'},'Início',h('input',{type:'time',value:hora(p.ini),onchange:e=>{if(e.target.value){p.ini=min(e.target.value);mudar();}}})),h('label',{class:'c'},'Fim',h('input',{type:'time',value:hora(p.fim),onchange:e=>{if(e.target.value){p.fim=min(e.target.value,true);mudar();}}}))),
      h('div',{class:'lin'},h('div',{class:'dd'},ORDEM.map(d=>h('button',{'aria-pressed':String(p.dias.includes(d)),onclick:()=>{p.dias=p.dias.includes(d)?p.dias.filter(x=>x!==d):[...p.dias,d];mudar();}},DIAS[d]))),h('div',{class:'esp'}),
        h('button',{onclick:()=>novaProg([],p.ini,p.fim,p)},'Duplicar'),h('button',{class:'x',onclick:()=>perguntar('Excluir programação',`"${p.nome}" sai da grade. As mídias continuam na biblioteca.`,'Excluir',()=>{E.programacoes=E.programacoes.filter(x=>x!==p);sel='padrao';mudar();})},'Excluir'))):
      h('p',{class:'mudo'},'Passa sempre que não houver outra programação no horário.'),
    seq,l.length?h('p',{class:'mudo'},`${l.length} ${l.length===1?'mídia':'mídias'}${total?`, cerca de ${Math.floor(total/60)?Math.floor(total/60)+' min ':''}${total%60} s por volta`:''}`):null);
}
function desenhar(primeira){
  if(!E)return;
  const s=document.getElementById('sem'),pos=s?[s.scrollTop,s.scrollLeft]:null,pr=problemas(),y=scrollY;
  app.replaceChildren(h('header',{},h('div',{class:'lin'},h('h1',{},'TV da recepção'),h('span',{class:'mudo',role:'status'},E.subindo.length?'Enviando arquivos...':situacao||(E.mudou?'Alterações não publicadas':'Tudo publicado')),h('div',{class:'esp'}),
      h('a',{href:'../',target:'_blank',rel:'noopener'},'Ver a TV'),h('button',{onclick:ajustes},'Ajustes'),
      E.mudou&&h('button',{disabled:ocupado||!!E.subindo.length,onclick:()=>perguntar('Descartar alterações','Tudo volta para a última versão publicada.','Descartar',()=>carregar().catch(e=>recado(e.message,true)))},'Descartar'),
      h('button',{onclick:()=>E.mudou?perguntar('Sair sem publicar','As alterações não publicadas serão perdidas.','Sair',()=>telaEntrar()):telaEntrar()},'Sair'),
      h('button',{class:'p',disabled:!E.mudou||ocupado||!!pr.length||!!E.subindo.length,onclick:()=>publicar()},'Publicar na TV')),
      pr.map(t=>h('p',{class:'erro',style:{marginTop:'6px'}},t))),
    h('main',{class:'corpo'},biblioteca(),h('div',{class:'princ'},semana(),editor())));
  const n=document.getElementById('sem');
  if(pos){n.scrollTop=pos[0];n.scrollLeft=pos[1];}else n.scrollTop=7*32-8;
  if(!primeira)scrollTo(0,y);
}
addEventListener('beforeunload',e=>{if(E&&(E.mudou||E.subindo.length||ocupado))e.preventDefault();});
// Arquivo solto fora da area nao pode abrir no lugar do painel.
addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();});
addEventListener('drop',e=>{if(e.dataTransfer.files.length&&!e.defaultPrevented){e.preventDefault();if(E)enviar(e.dataTransfer.files);}});
telaEntrar();
