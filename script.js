// ELEMENTOS
const modoEl = document.getElementById('modo');
const efeitoEl = document.getElementById('efeito');
const molduraEl = document.getElementById('moldura');
const painelAdesivos = document.getElementById('painel-adesivos');
const adesivoBtns = Array.from(document.querySelectorAll('.adesivo'));

const video = document.getElementById('webcam');
const overlay = document.getElementById('overlay'); // canvas overlay para posicionar adesivos antes da captura/gravação
const overlayCtx = overlay.getContext('2d');
const hiddenCapture = document.getElementById('hidden-capture'); // canvas para compor frames ao gravar
const hiddenCtx = hiddenCapture.getContext('2d');

const btnLigar = document.getElementById('btnLigar');
const btnTirar = document.getElementById('btnTirar');
const btnDesligar = document.getElementById('btnDesligar');

const controlesFoto = document.getElementById('controles-foto');
const controlesVideo = document.getElementById('controles-video');

const btnLigarVideo = document.getElementById('btnLigarVideo');
const btnGravar = document.getElementById('btnGravar');
const btnPausar = document.getElementById('btnPausar');
const btnEncerrar = document.getElementById('btnEncerrar');
const btnDesligarVideo = document.getElementById('btnDesligarVideo');

const btnEspelho = document.getElementById('btnEspelho');
const tituloAoVivo = document.getElementById('titulo-ao-vivo');

const saida = document.getElementById('saida');
const btnSalvar = document.getElementById('btnSalvar');
const btnEditarResultado = document.getElementById('btnEditarResultado');

const feedback = document.getElementById('feedback');

let stream = null;
let mediaRecorder = null;
let recordedBlobURL = null;
let recording = false;
let recordingPaused = false;

// estado espelho
let espelhado = false;

// stickers array usado tanto no overlay quanto no resultado (objetos: {emoji,x,y,size})
let stickersOverlay = []; // stickers que ficam no overlay (pré-captura / pré-gravação)
let stickersResultado = []; // stickers quando estiver editando no resultado (para foto ou overlay do vídeo)

// arrastar estado para overlay/resultado
let dragging = null;
let draggingContext = null; // 'overlay' ou 'resultado'

// ajuste tamanhos
function resizeCanvasToVideo() {
  const rect = video.getBoundingClientRect();
  overlay.width = video.videoWidth || 480;
  overlay.height = video.videoHeight || 360;
  overlay.style.width = `${rect.width}px`;
  overlay.style.height = `${rect.height}px`;

  hiddenCapture.width = overlay.width;
  hiddenCapture.height = overlay.height;
}
video.addEventListener('loadedmetadata', resizeCanvasToVideo);
window.addEventListener('resize', () => {
  // manter overlay dimensionado visualmente; canvas internal size stays synced on metadata load
  const rect = video.getBoundingClientRect();
  overlay.style.width = `${rect.width}px`;
  overlay.style.height = `${rect.height}px`;
});

// render loop do overlay (desenha só os stickers do overlay)
function redrawOverlay() {
  overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
  overlayCtx.font = '40px sans-serif';
  overlayCtx.textAlign = 'center';
  overlayCtx.textBaseline = 'middle';
  stickersOverlay.forEach(s => {
    overlayCtx.fillText(s.emoji, s.x, s.y);
  });
}
function redrawResultadoOverlayCanvas(ctxArr, stickersArr) {
  // ctxArr pode ser contexto do resultado (canvas)
  const ctxR = ctxArr;
  ctxR.clearRect(0, 0, ctxR.canvas.width, ctxR.canvas.height);
  ctxR.font = '40px sans-serif';
  ctxR.textAlign = 'center';
  ctxR.textBaseline = 'middle';
  stickersArr.forEach(s => ctxR.fillText(s.emoji, s.x, s.y));
}

// MODO (foto / video)
modoEl.addEventListener('change', () => {
  const m = modoEl.value;
  if (m === 'foto') {
    controlesFoto.style.display = 'flex';
    controlesVideo.style.display = 'none';
    tituloAoVivo.textContent = 'Ao Vivo (Foto)';
  } else {
    controlesFoto.style.display = 'none';
    controlesVideo.style.display = 'flex';
    tituloAoVivo.textContent = 'Ao Vivo (Vídeo)';
  }
});

// LIGAR câmera (foto)
btnLigar.addEventListener('click', async () => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: true });
    video.srcObject = stream;
    feedback.textContent = 'Câmera ligada (foto).';
    // aguardamos metadata para setar canvas size
    video.onloadedmetadata = () => {
      resizeCanvasToVideo();
      redrawOverlay();
    };
  } catch (err) {
    feedback.textContent = 'Erro ao acessar a câmera: ' + err.message;
  }
});

// LIGAR câmera (vídeo, com áudio)
btnLigarVideo.addEventListener('click', async () => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    video.srcObject = stream;
    feedback.textContent = 'Câmera ligada (vídeo).';
    video.onloadedmetadata = () => {
      resizeCanvasToVideo();
      redrawOverlay();
    };
  } catch (err) {
    feedback.textContent = 'Erro ao acessar a câmera: ' + err.message;
  }
});

// DESLIGAR
function stopCamera() {
  if (stream) {
    stream.getTracks().forEach(t => t.stop());
    stream = null;
    video.srcObject = null;
    feedback.textContent = 'Câmera desligada.';
  }
}
btnDesligar.addEventListener('click', stopCamera);
btnDesligarVideo.addEventListener('click', stopCamera);

// ESPELHAR - aplica à visualização ao vivo
btnEspelho.addEventListener('click', () => {
  espelhado = !espelhado;
  video.style.transform = espelhado ? 'scaleX(-1)' : 'scaleX(1)';
  // também invertemos overlay visualmente (canvas drawing not mirrored; we mirror drawing during capture)
  overlay.style.transform = espelhado ? 'scaleX(-1)' : 'scaleX(1)';
});

// ADICIONAR adesivo (no overlay) — clique nos botões
adesivoBtns.forEach(b => {
  b.addEventListener('click', () => {
    if (stickersOverlay.length >= 10) {
      feedback.textContent = 'Máximo de 10 adesivos no overlay.';
      return;
    }
    // colocar no centro do overlay por padrão
    const sx = (overlay.width || 480) / 2;
    const sy = (overlay.height || 360) / 2;
    stickersOverlay.push({ emoji: b.textContent, x: sx, y: sy, size: 40 });
    redrawOverlay();
  });
});

// ARRASTRAR adesivos — lidamos com overlay canvas
overlay.addEventListener('mousedown', (ev) => {
  const rect = overlay.getBoundingClientRect();
  const x = (ev.clientX - rect.left) * (overlay.width / rect.width);
  const y = (ev.clientY - rect.top) * (overlay.height / rect.height);
  dragging = stickersOverlay.find(s => Math.abs(x - s.x) < 25 && Math.abs(y - s.y) < 25);
  draggingContext = 'overlay';
});
overlay.addEventListener('mousemove', (ev) => {
  if (!dragging || draggingContext !== 'overlay') return;
  const rect = overlay.getBoundingClientRect();
  const x = (ev.clientX - rect.left) * (overlay.width / rect.width);
  const y = (ev.clientY - rect.top) * (overlay.height / rect.height);
  dragging.x = x;
  dragging.y = y;
  redrawOverlay();
});
overlay.addEventListener('mouseup', () => { dragging = null; draggingContext = null; });
overlay.addEventListener('mouseleave', () => { dragging = null; draggingContext = null; });

// TIRAR FOTO: desenha o vídeo + overlay + moldura no hiddenCapture, depois mostra resultado editável (canvas) onde se pode continuar editando
btnTirar.addEventListener('click', () => {
  if (!stream) { feedback.textContent = 'Ligue a câmera antes de tirar a foto.'; return; }
  // preparar tamanho do hidden canvas igual ao overlay
  hiddenCapture.width = overlay.width;
  hiddenCapture.height = overlay.height;

  // desenhar vídeo no hidden
  hiddenCtx.save();
  hiddenCtx.clearRect(0, 0, hiddenCapture.width, hiddenCapture.height);

  // se estiver espelhado, desenhar espelhado
  if (espelhado) {
    hiddenCtx.translate(hiddenCapture.width, 0);
    hiddenCtx.scale(-1, 1);
    hiddenCtx.drawImage(video, 0, 0, hiddenCapture.width, hiddenCapture.height);
    hiddenCtx.setTransform(1,0,0,1,0,0); // reset
  } else {
    hiddenCtx.drawImage(video, 0, 0, hiddenCapture.width, hiddenCapture.height);
  }

  // desenhar stickersOverlay (posições são referentes a canvas)
  hiddenCtx.font = '40px sans-serif';
  hiddenCtx.textAlign = 'center';
  hiddenCtx.textBaseline = 'middle';
  stickersOverlay.forEach(s => hiddenCtx.fillText(s.emoji, s.x, s.y));

  // desenhar moldura
  aplicarMolduraNoCtx(hiddenCtx, molduraEl.value, hiddenCapture.width, hiddenCapture.height);

  // aqui NÃO aplicamos efeito ainda (efeitos serão aplicados no resultado editável conforme sua escolha)
  // agora mostrar resultado como canvas editável
  showFotoResultadoFromCanvas(hiddenCapture);
  feedback.textContent = 'Foto capturada. Faça edições no resultado.';
});

// função que copia hiddenCapture para um canvas de resultado editável (onde o usuário pode reposicionar adesivos, aplicar efeito, moldura, espelho)
function showFotoResultadoFromCanvas(srcCanvas) {
  // criar canvas resultado
  const resCanvas = document.createElement('canvas');
  resCanvas.width = srcCanvas.width;
  resCanvas.height = srcCanvas.height;
  resCanvas.style.maxWidth = '480px';
  resCanvas.style.borderRadius = '10px';
  const resCtx = resCanvas.getContext('2d');

  // desenhar base (frame capturado)
  resCtx.drawImage(srcCanvas, 0, 0);

  // inicializar stickersResultado com os stickersOverlay (copiar)
  stickersResultado = stickersOverlay.map(s => ({...s}));

  // desenhar stickersResultado sobre o canvas (já desenhados pela base — mas vamos redesenhar para facilitar edição)
  desenharStickersNoCtx(resCtx, stickersResultado);

  // montar UI no resultado: limpar e colocar o canvas
  saida.innerHTML = '';
  saida.appendChild(resCanvas);

  // permitir arrastar stickers no resultado (sem conflitar com overlay)
  resCanvas.addEventListener('mousedown', (ev) => {
    const rect = resCanvas.getBoundingClientRect();
    const x = (ev.clientX - rect.left) * (resCanvas.width / rect.width);
    const y = (ev.clientY - rect.top) * (resCanvas.height / rect.height);
    dragging = stickersResultado.find(s => Math.abs(x - s.x) < 25 && Math.abs(y - s.y) < 25);
    draggingContext = 'resultado';
  });
  resCanvas.addEventListener('mousemove', (ev) => {
    if (!dragging || draggingContext !== 'resultado') return;
    const rect = resCanvas.getBoundingClientRect();
    const x = (ev.clientX - rect.left) * (resCanvas.width / rect.width);
    const y = (ev.clientY - rect.top) * (resCanvas.height / rect.height);
    dragging.x = x; dragging.y = y;
    // redraw background (the captured photo) then stickers
    resCtx.clearRect(0, 0, resCanvas.width, resCanvas.height);
    resCtx.drawImage(srcCanvas, 0, 0);
    desenharStickersNoCtx(resCtx, stickersResultado);
  });
  resCanvas.addEventListener('mouseup', () => { dragging = null; draggingContext = null; });
  resCanvas.addEventListener('mouseleave', () => { dragging = null; draggingContext = null; });

  // aplicar efeito/moldura/espelho em tempo real no resultado conforme controles
  function aplicarAjustesResultado() {
    // redesenha base -> apply effect on top -> draw stickers -> draw moldura
    resCtx.clearRect(0,0,resCanvas.width,resCanvas.height);
    resCtx.drawImage(srcCanvas, 0, 0);

    // effect
    aplicarEfeitoNoCtx(resCtx, efeitoEl.value, resCanvas.width, resCanvas.height);

    // stickers
    desenharStickersNoCtx(resCtx, stickersResultado);

    // moldura
    aplicarMolduraNoCtx(resCtx, molduraEl.value, resCanvas.width, resCanvas.height);

    // espelho visual no resultado canvas (we redraw mirrored if espelhado)
    if (espelhado) {
      // create temporary copy and mirror
      const tmp = document.createElement('canvas');
      tmp.width = resCanvas.width; tmp.height = resCanvas.height;
      const tctx = tmp.getContext('2d');
      tctx.drawImage(resCanvas, 0, 0);
      resCtx.save();
      resCtx.clearRect(0,0,resCanvas.width,resCanvas.height);
      resCtx.translate(resCanvas.width, 0);
      resCtx.scale(-1,1);
      resCtx.drawImage(tmp, 0, 0);
      resCtx.restore();
    }
  }

  // listeners para alterar efeitos/moldura/espelho no resultado
  efeitoEl.addEventListener('change', aplicarAjustesResultado);
  molduraEl.addEventListener('change', aplicarAjustesResultado);
  btnEspelho.addEventListener('click', aplicarAjustesResultado);

  // habilita botão salvar (salva a imagem atual do canvas)
  btnSalvar.onclick = () => {
    const a = document.createElement('a');
    a.href = resCanvas.toDataURL('image/png');
    a.download = 'foto-edited.png';
    a.click();
  };

  // editar resultado (já está editável; o botão pode focar)
  btnEditarResultado.onclick = () => resCanvas.scrollIntoView({behavior:'smooth'});
}

// desenha stickers em um contexto
function desenharStickersNoCtx(ctx, stickersArr) {
  ctx.font = '40px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  stickersArr.forEach(s => ctx.fillText(s.emoji, s.x, s.y));
}

// aplicar moldura em um contexto
function aplicarMolduraNoCtx(ctx, tipo, w, h) {
  ctx.save();
  ctx.lineWidth = 20;
  if (tipo === 'classica') ctx.strokeStyle = '#b5651d';
  else if (tipo === 'moderna') ctx.strokeStyle = '#333';
  else if (tipo === 'divertida') ctx.strokeStyle = '#ff69b4';
  else { ctx.restore(); return; }
  ctx.strokeRect(0,0,w,h);
  ctx.restore();
}

// aplicar efeito (aplica no contexto fornecido)
function aplicarEfeitoNoCtx(ctx, tipo, w, h) {
  if (tipo === 'pb') {
    const imgData = ctx.getImageData(0,0,w,h);
    const d = imgData.data;
    for (let i=0;i<d.length;i+=4) {
      const avg = (d[i]+d[i+1]+d[i+2]) / 3;
      d[i]=d[i+1]=d[i+2]=avg;
    }
    ctx.putImageData(imgData,0,0);
  } else if (tipo === 'vintage') {
    ctx.fillStyle = 'rgba(255,200,100,0.18)';
    ctx.fillRect(0,0,w,h);
  }
}

// ---------- VIDEO: gravação incluindo overlays ----------
// Para gravar com adesivos e moldura, usamos hiddenCapture: desenhamos a cada frame video + stickersOverlay + moldura,
// e criamos mediaRecorder a partir de hiddenCapture.captureStream()

let drawInterval = null;
function startCompositorLoop() {
  // ajusta hiddenCapture para o tamanho atual do overlay (video)
  hiddenCapture.width = overlay.width;
  hiddenCapture.height = overlay.height;

  if (drawInterval) clearInterval(drawInterval);
  // desenha a 30fps
  drawInterval = setInterval(() => {
    if (!video || video.readyState < 2) return;
    // desenha frame do video
    hiddenCtx.clearRect(0,0,hiddenCapture.width, hiddenCapture.height);
    if (espelhado) {
      hiddenCtx.save();
      hiddenCtx.translate(hiddenCapture.width, 0);
      hiddenCtx.scale(-1, 1);
      hiddenCtx.drawImage(video, 0, 0, hiddenCapture.width, hiddenCapture.height);
      hiddenCtx.restore();
    } else {
      hiddenCtx.drawImage(video, 0, 0, hiddenCapture.width, hiddenCapture.height);
    }
    // desenhar stickersOverlay
    hiddenCtx.font = '40px sans-serif';
    hiddenCtx.textAlign = 'center';
    hiddenCtx.textBaseline = 'middle';
    stickersOverlay.forEach(s => hiddenCtx.fillText(s.emoji, s.x, s.y));
    // desenhar moldura atual
    aplicarMolduraNoCtx(hiddenCtx, molduraEl.value, hiddenCapture.width, hiddenCapture.height);
  }, 1000/30);
}
function stopCompositorLoop() {
  if (drawInterval) { clearInterval(drawInterval); drawInterval = null; }
}

// gravação
btnGravar.addEventListener('click', () => {
  if (!stream) { feedback.textContent = 'Ligue a câmera antes de gravar.'; return; }
  // iniciar loop compositor (se já não iniciado)
  startCompositorLoop();

  const composedStream = hiddenCapture.captureStream(30); // 30 fps
  // adicionar áudio original (se camera tiver audio)
  const audioTracks = stream.getAudioTracks();
  if (audioTracks && audioTracks.length) {
    composedStream.addTrack(audioTracks[0]);
  }

  mediaRecorder = new MediaRecorder(composedStream, { mimeType: 'video/webm; codecs=vp8,opus' });
  const chunksLocal = [];
  mediaRecorder.ondataavailable = e => { if (e.data && e.data.size) chunksLocal.push(e.data); };
  mediaRecorder.onstop = () => {
    const blob = new Blob(chunksLocal, { type: 'video/webm' });
    if (recordedBlobURL) URL.revokeObjectURL(recordedBlobURL);
    recordedBlobURL = URL.createObjectURL(blob);

    // mostrar no resultado: video + overlay canvas editável (stickersResultado)
    showVideoResultado(recordedBlobURL);
    stopCompositorLoop();
    feedback.textContent = 'Gravação finalizada.';
  };

  mediaRecorder.start();
  recording = true;
  feedback.textContent = 'Gravando...';
});

// pausar / resumir gravação
btnPausar.addEventListener('click', () => {
  if (!mediaRecorder) return;
  if (mediaRecorder.state === 'recording') {
    mediaRecorder.pause();
    feedback.textContent = 'Gravação pausada.';
  } else if (mediaRecorder.state === 'paused') {
    mediaRecorder.resume();
    feedback.textContent = 'Gravação retomada.';
  }
});

// encerrar gravação
btnEncerrar.addEventListener('click', () => {
  if (!mediaRecorder) return;
  mediaRecorder.stop();
  recording = false;
});

// show video result with editable overlay (stickersResultado)
function showVideoResultado(videoURL) {
  saida.innerHTML = '';

  // container que posiciona video + canvas overlay (resultado)
  const wrapper = document.createElement('div');
  wrapper.style.position = 'relative';
  wrapper.style.width = '100%';
  wrapper.style.maxWidth = '480px';

  const vid = document.createElement('video');
  vid.src = videoURL;
  vid.controls = true;
  vid.style.width = '100%';
  vid.style.display = 'block';
  wrapper.appendChild(vid);

  // overlay canvas that user can edit (stickers etc)
  const resOverlay = document.createElement('canvas');
  resOverlay.width = hiddenCapture.width;
  resOverlay.height = hiddenCapture.height;
  resOverlay.className = 'overlay-canvas';
  resOverlay.style.position = 'absolute';
  resOverlay.style.left = '0';
  resOverlay.style.top = '0';
  resOverlay.style.pointerEvents = 'auto';
  wrapper.appendChild(resOverlay);

  const resCtx = resOverlay.getContext('2d');

  // initial stickersResultado from stickersOverlay copy
  stickersResultado = stickersOverlay.map(s => ({...s}));

  // draw function for overlay
  function redrawResOverlay() {
    resCtx.clearRect(0,0,resOverlay.width,resOverlay.height);
    resCtx.font = '40px sans-serif';
    resCtx.textAlign = 'center';
    resCtx.textBaseline = 'middle';
    stickersResultado.forEach(s => resCtx.fillText(s.emoji, s.x, s.y));
    // draw moldura visually on overlay (so user sees it)
    aplicarMolduraNoCtx(resCtx, molduraEl.value, resOverlay.width, resOverlay.height);
  }
  redrawResOverlay();

  // enable dragging on resOverlay
  resOverlay.addEventListener('mousedown', (ev) => {
    const rect = resOverlay.getBoundingClientRect();
    const x = (ev.clientX - rect.left) * (resOverlay.width / rect.width);
    const y = (ev.clientY - rect.top) * (resOverlay.height / rect.height);
    dragging = stickersResultado.find(s => Math.abs(x - s.x) < 25 && Math.abs(y - s.y) < 25);
    draggingContext = 'resultado';
  });
  resOverlay.addEventListener('mousemove', (ev) => {
    if (!dragging || draggingContext !== 'resultado') return;
    const rect = resOverlay.getBoundingClientRect();
    const x = (ev.clientX - rect.left) * (resOverlay.width / rect.width);
    const y = (ev.clientY - rect.top) * (resOverlay.height / rect.height);
    dragging.x = x; dragging.y = y;
    redrawResOverlay();
  });
  resOverlay.addEventListener('mouseup', () => { dragging = null; draggingContext = null; });
  resOverlay.addEventListener('mouseleave', () => { dragging = null; draggingContext = null; });

  // effect changes on result: for video we change CSS filter on video element to preview PB / vintage
  efeitoEl.addEventListener('change', () => {
    const ef = efeitoEl.value;
    if (ef === 'pb') vid.style.filter = 'grayscale(100%)';
    else if (ef === 'vintage') vid.style.filter = 'sepia(0.4) contrast(1.05)';
    else vid.style.filter = '';
  });

  // moldura change redraws overlay (moldura visually shown on overlay)
  molduraEl.addEventListener('change', redrawResOverlay);

  // espelho: mirror the video element + overlay
  btnEspelho.addEventListener('click', () => {
    const mirrored = video.style.transform === 'scaleX(-1)' || vid.style.transform === 'scaleX(-1)';
    vid.style.transform = mirrored ? 'scaleX(1)' : 'scaleX(-1)';
    resOverlay.style.transform = mirrored ? 'scaleX(1)' : 'scaleX(-1)';
  });

  // save/download video raw (original recorded)
  btnSalvar.onclick = () => {
    if (!recordedBlobURL) { feedback.textContent = 'Nenhum vídeo gravado para baixar.'; return; }
    const a = document.createElement('a');
    a.href = recordedBlobURL;
    a.download = 'gravacao.webm';
    a.click();
  };

  saida.appendChild(wrapper);
  // play the video automatically? leave to user
}

// SALVAR foto/editada - caso resultado seja foto canvas, o botão salvar será configurado quando o resultado for exibido
btnSalvar.onclick = () => {
  // caso não tenha sido configurado por foto/vid result, informar
  if (!saida.firstChild) {
    feedback.textContent = 'Nada para baixar ainda.';
  } else {
    // se a saída for canvas (foto editável), o botão já foi setado no momento da geração da foto
    feedback.textContent = 'Use o botão "Editar no Resultado" se quiser ajustar antes de salvar.';
  }
};

// permitir adicionar adesivos direto no resultado (quando houver resultado)
btnEditarResultado.addEventListener('click', () => {
  // se o resultado contém canvas (foto), foco no canvas; se tiver vídeo com overlay, foco no overlay
  const r = saida.querySelector('canvas');
  if (r) { r.scrollIntoView({behavior:'smooth'}); return; }
  const rg = saida.querySelector('.overlay-canvas');
  if (rg) rg.scrollIntoView({behavior:'smooth'});
});

// Ao iniciar, desenha overlay vazio
redrawOverlay();
