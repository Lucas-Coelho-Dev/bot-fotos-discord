// Extrai o token da URL (/upload/:token)
const pathSegments = window.location.pathname.split('/').filter(Boolean);
const sessionToken = pathSegments[pathSegments.length - 1];

// Elementos da DOM
const uploadFormContainer = document.getElementById('uploadFormContainer');
const expiredScreen = document.getElementById('expiredScreen');
const successScreen = document.getElementById('successScreen');
const uploadForm = document.getElementById('uploadForm');
const clientNameInput = document.getElementById('clientName');
const workplaceInput = document.getElementById('workplace');
const cameraInput = document.getElementById('cameraInput');
const galleryInput = document.getElementById('galleryInput');
const cameraBtn = document.getElementById('cameraBtn');
const galleryBtn = document.getElementById('galleryBtn');
const previewGrid = document.getElementById('previewGrid');
const photoCountBadge = document.getElementById('photoCountBadge');
const submitBtn = document.getElementById('submitBtn');
const btnText = submitBtn.querySelector('.btn-text');
const loadingSpinner = document.getElementById('loadingSpinner');
const errorAlert = document.getElementById('errorAlert');
const sendMoreBtn = document.getElementById('sendMoreBtn');
const qrCodeCard = document.getElementById('qrCodeCard');
const qrCodeImg = document.getElementById('qrCodeImg');

// O QR Code começa oculto no HTML para nunca aparecer brevemente no celular.
// No computador (e quando a página não veio de um QR Code) a página mostra só
// o QR Code, para o envio ser feito pelo celular. No celular mostra só o
// formulário de envio. O botão "Prefiro enviar por este computador" libera o
// formulário no computador, para quem tem as fotos salvas no PC.
const openedFromQrCode = new URLSearchParams(window.location.search).get('source') === 'qr';
const userAgent = navigator.userAgent || '';
const isMobileDevice =
  navigator.userAgentData?.mobile === true ||
  /Android|iPhone|iPad|iPod|IEMobile|Opera Mini/i.test(userAgent) ||
  (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1) ||
  (window.matchMedia('(pointer: coarse)').matches && window.matchMedia('(max-width: 900px)').matches);
const shouldShowQrCode = !openedFromQrCode && !isMobileDevice;

const useComputerBtn = document.getElementById('useComputerBtn');

if (qrCodeCard && shouldShowQrCode) {
  qrCodeCard.classList.remove('hidden');
  uploadForm.classList.add('hidden');
}

if (useComputerBtn) {
  useComputerBtn.addEventListener('click', () => {
    qrCodeCard.classList.add('hidden');
    uploadForm.classList.remove('hidden');
    clientNameInput.focus();
  });
}

// Estado das fotos selecionadas. Os limites reais vêm do servidor em
// /api/session; estes valores são apenas o padrão até a resposta chegar.
let selectedFiles = [];
let MAX_PHOTOS = 3;
let MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
let isSubmitting = false;
const UPLOAD_TIMEOUT_MS = 3 * 60 * 1000;
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

// URLs de pré-visualização criadas para cada arquivo, liberadas ao remover/enviar.
const previewUrls = new Map();

function formatMb(bytes) {
  return (bytes / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
}

// 1. Validação inicial do Token da Sessão
async function checkSession() {
  if (!sessionToken || sessionToken === 'upload') {
    showExpired();
    return;
  }

  // Só baixa a imagem do QR Code quando o cartão realmente será exibido.
  if (qrCodeImg && shouldShowQrCode) {
    qrCodeImg.src = `/api/qrcode/${sessionToken}`;
  }

  try {
    const res = await fetch(`/api/session/${sessionToken}`, { cache: 'no-store' });
    if (res.status === 404) {
      showExpired();
      return;
    }
    if (!res.ok) {
      showError('O servidor está indisponível no momento. Tente novamente em instantes.');
      return;
    }
    const data = await res.json();
    if (!data.valid) {
      showExpired();
      return;
    }
    if (Number.isFinite(data.maxPhotos)) MAX_PHOTOS = data.maxPhotos;
    if (Number.isFinite(data.maxFileSizeBytes)) MAX_FILE_SIZE_BYTES = data.maxFileSizeBytes;
    updatePreview();
  } catch (err) {
    console.error('Erro ao verificar sessão:', err);
    showError('Não foi possível verificar a conexão com o servidor.');
  }
}

function showExpired() {
  uploadFormContainer.classList.add('hidden');
  successScreen.classList.add('hidden');
  expiredScreen.classList.remove('hidden');
}

function showError(message) {
  errorAlert.textContent = message;
  errorAlert.classList.remove('hidden');
}

function clearError() {
  errorAlert.textContent = '';
  errorAlert.classList.add('hidden');
}

// 2. Disparadores de escolha (Câmera ou Galeria)
cameraBtn.addEventListener('click', () => {
  if (selectedFiles.length >= MAX_PHOTOS) {
    showError(`Você já selecionou o limite de ${MAX_PHOTOS} fotos.`);
    return;
  }
  clearError();
  cameraInput.click();
});

galleryBtn.addEventListener('click', () => {
  if (selectedFiles.length >= MAX_PHOTOS) {
    showError(`Você já selecionou o limite de ${MAX_PHOTOS} fotos.`);
    return;
  }
  clearError();
  galleryInput.click();
});

// 3. Captura e processamento de fotos
function isAcceptedImage(file) {
  if (ACCEPTED_TYPES.includes(file.type)) return true;
  // Alguns celulares não informam o tipo de fotos HEIC.
  return !file.type && /\.(heic|heif)$/i.test(file.name || '');
}

// 3.1 Redução das fotos no próprio celular antes do envio.
// Fotos de câmeras modernas (12–50 MP) são reduzidas para no máximo 2560 px
// no lado maior, em JPEG 85%. O envio fica muito mais rápido, sempre cabe no
// limite do Discord, a orientação da câmera é aplicada e os metadados da foto
// (incluindo localização GPS) são descartados.
const RESIZE_MAX_SIDE = 2560;
const JPEG_QUALITY = 0.85;
const MAX_ORIGINAL_BYTES = 60 * 1024 * 1024; // acima disso nem tenta processar
let preparingCount = 0;

async function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // cai para o <img> abaixo (ex.: Safari antigo)
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasToJpeg(canvas, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

async function shrinkImage(file) {
  const image = await decodeImage(file);
  const width = image.width || image.naturalWidth;
  const height = image.height || image.naturalHeight;
  if (!width || !height) throw new Error('decode');

  let scale = Math.min(1, RESIZE_MAX_SIDE / Math.max(width, height));
  let quality = JPEG_QUALITY;

  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff'; // fundo branco para PNG com transparência
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

      const blob = await canvasToJpeg(canvas, quality);
      canvas.width = 0; // libera a memória do canvas (importante no iPhone)
      canvas.height = 0;
      if (!blob) throw new Error('encode');

      if (blob.size <= MAX_FILE_SIZE_BYTES) {
        const baseName = (file.name || 'foto').replace(/\.[^.]+$/, '') || 'foto';
        return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
      }
      // Ainda grande demais (muito raro): reduz qualidade e tamanho.
      quality = Math.max(0.6, quality - 0.1);
      scale *= 0.8;
    }
    throw new Error('too-large');
  } finally {
    if (typeof image.close === 'function') image.close();
  }
}

async function prepareFile(file) {
  if (!isAcceptedImage(file)) {
    return { error: `"${file.name || 'arquivo'}" não é uma foto aceita (use JPEG, PNG, WebP ou HEIC).` };
  }
  if (file.size > MAX_ORIGINAL_BYTES) {
    return { error: `"${file.name || 'foto'}" é grande demais (${formatMb(file.size)} MB).` };
  }
  try {
    return { file: await shrinkImage(file) };
  } catch (err) {
    console.warn('Não foi possível reduzir a foto; usando o arquivo original.', err);
    // Navegadores que não abrem HEIC (ex.: Chrome no Android) enviam o original.
    if (file.size <= MAX_FILE_SIZE_BYTES) return { file };
    return {
      error: `"${file.name || 'foto'}" tem ${formatMb(file.size)} MB e não pôde ser reduzida neste aparelho; o limite é ${formatMb(MAX_FILE_SIZE_BYTES)} MB por foto.`,
    };
  }
}

function setPreparing(delta) {
  preparingCount = Math.max(0, preparingCount + delta);
  if (preparingCount > 0) {
    btnText.textContent = 'Preparando fotos...';
    loadingSpinner.classList.remove('hidden');
  } else if (!isSubmitting) {
    btnText.textContent = 'Confirmar e Enviar Fotos';
    loadingSpinner.classList.add('hidden');
  }
  validateForm();
}

async function handleIncomingFiles(fileList, inputElement) {
  const files = Array.from(fileList);
  inputElement.value = '';
  if (!files.length) return;

  const problems = [];
  const remainingSlots = MAX_PHOTOS - selectedFiles.length - preparingCount;
  if (files.length > remainingSlots) {
    problems.push(`Foram adicionadas apenas ${Math.max(remainingSlots, 0)} foto(s) para respeitar o limite de ${MAX_PHOTOS}.`);
  }
  const toProcess = files.slice(0, Math.max(remainingSlots, 0));

  clearError();
  setPreparing(toProcess.length);
  try {
    // Uma por vez para não estourar a memória do celular.
    for (const original of toProcess) {
      const result = await prepareFile(original);
      setPreparing(-1);
      if (result.error) {
        problems.push(result.error);
        continue;
      }
      selectedFiles.push(result.file);
      previewUrls.set(result.file, URL.createObjectURL(result.file));
      updatePreview();
    }
  } finally {
    if (preparingCount > 0) setPreparing(-preparingCount);
  }

  if (problems.length) showError(problems.join(' '));
  updatePreview();
  validateForm();
}

cameraInput.addEventListener('change', (e) => handleIncomingFiles(e.target.files, cameraInput));
galleryInput.addEventListener('change', (e) => handleIncomingFiles(e.target.files, galleryInput));

function releasePreview(file) {
  const url = previewUrls.get(file);
  if (url) URL.revokeObjectURL(url);
  previewUrls.delete(file);
}

function clearSelectedFiles() {
  selectedFiles.forEach(releasePreview);
  selectedFiles = [];
}

// 4. Atualização da Grid de Pré-visualização
function updatePreview() {
  previewGrid.innerHTML = '';
  photoCountBadge.textContent = `${selectedFiles.length} / ${MAX_PHOTOS}`;

  selectedFiles.forEach((file, index) => {
    const item = document.createElement('div');
    item.className = 'preview-item';

    const img = document.createElement('img');
    img.src = previewUrls.get(file) || '';
    img.alt = `Foto ${index + 1}`;

    const badge = document.createElement('span');
    badge.className = 'preview-number';
    badge.textContent = `#${index + 1}`;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn-remove-photo';
    removeBtn.innerHTML = '&times;';
    removeBtn.title = 'Remover foto';
    removeBtn.setAttribute('aria-label', `Remover foto ${index + 1}`);
    removeBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      if (isSubmitting) return;
      releasePreview(file);
      selectedFiles = selectedFiles.filter((f) => f !== file);
      updatePreview();
      validateForm();
    });

    item.appendChild(img);
    item.appendChild(badge);
    item.appendChild(removeBtn);
    previewGrid.appendChild(item);
  });

  // Desabilita os botões de seleção se já atingiu o limite
  const atLimit = selectedFiles.length + preparingCount >= MAX_PHOTOS;
  cameraBtn.style.opacity = atLimit ? '0.4' : '1';
  galleryBtn.style.opacity = atLimit ? '0.4' : '1';
  cameraBtn.style.pointerEvents = atLimit ? 'none' : 'auto';
  galleryBtn.style.pointerEvents = atLimit ? 'none' : 'auto';
  cameraBtn.setAttribute('aria-disabled', String(atLimit));
  galleryBtn.setAttribute('aria-disabled', String(atLimit));
}

// 5. Validação dos campos para liberar botão de envio
function validateForm() {
  const hasName = clientNameInput.value.trim().length > 0;
  const hasWorkplace = workplaceInput.value.trim().length > 0;
  const hasPhotos = selectedFiles.length > 0 && selectedFiles.length <= MAX_PHOTOS;

  submitBtn.disabled = isSubmitting || preparingCount > 0 || !(hasName && hasWorkplace && hasPhotos);
}

clientNameInput.addEventListener('input', validateForm);
workplaceInput.addEventListener('input', validateForm);

// 6. Submissão do Formulário (XMLHttpRequest para mostrar o progresso)
function sendForm(formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/upload/${sessionToken}`);
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    });
    xhr.addEventListener('load', () => {
      let body = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null; // resposta não-JSON (ex.: página de erro do túnel)
      }
      resolve({ status: xhr.status, body });
    });
    xhr.addEventListener('error', () => reject(new Error('network')));
    xhr.addEventListener('timeout', () => reject(new Error('timeout')));
    xhr.send(formData);
  });
}

function messageForFailure(status, body) {
  if (body && typeof body.message === 'string' && body.message) return body.message;
  if (status === 413) return `As fotos são grandes demais. O limite é ${formatMb(MAX_FILE_SIZE_BYTES)} MB por foto.`;
  if (status === 429) return 'Muitos envios em pouco tempo. Aguarde alguns minutos e tente novamente.';
  if (status >= 500 || status === 0) return 'O servidor está indisponível no momento. Tente novamente em instantes.';
  return 'Erro ao processar envio das fotos.';
}

uploadForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (submitBtn.disabled || isSubmitting) return;

  clearError();
  setLoading(true);

  try {
    const formData = new FormData();
    formData.append('clientName', clientNameInput.value.trim());
    formData.append('workplace', workplaceInput.value.trim());

    selectedFiles.forEach((file) => {
      formData.append('photos', file, file.name);
    });

    const { status, body } = await sendForm(formData, (percent) => {
      btnText.textContent = percent < 100 ? `Enviando... ${percent}%` : 'Entregando no Discord...';
    });

    if (body && body.code === 'SESSION_EXPIRED') {
      showExpired();
      return;
    }

    if (status < 200 || status >= 300 || !body || !body.success) {
      throw new Error(messageForFailure(status, body));
    }

    // Sucesso! Libera a memória das pré-visualizações.
    clearSelectedFiles();
    updatePreview();
    uploadFormContainer.classList.add('hidden');
    successScreen.classList.remove('hidden');
  } catch (err) {
    console.error('Erro no upload:', err);
    if (err.message === 'network') {
      showError('Sem conexão com o servidor. Verifique sua internet e tente novamente.');
    } else if (err.message === 'timeout') {
      showError('O envio demorou demais. Verifique sua internet e tente novamente.');
    } else {
      showError(err.message || 'Falha ao enviar fotos. Verifique sua conexão e tente novamente.');
    }
  } finally {
    setLoading(false);
  }
});

function setLoading(isLoading) {
  isSubmitting = isLoading;
  submitBtn.disabled = isLoading;
  submitBtn.setAttribute('aria-busy', String(isLoading));
  if (isLoading) {
    btnText.textContent = 'Enviando...';
    loadingSpinner.classList.remove('hidden');
  } else {
    btnText.textContent = 'Confirmar e Enviar Fotos';
    loadingSpinner.classList.add('hidden');
    validateForm();
  }
}

// 7. Botão "Enviar mais fotos" na tela de sucesso
sendMoreBtn.addEventListener('click', () => {
  // Limpa as fotos anteriores, mas mantém nome e local para agilidade
  clearSelectedFiles();
  updatePreview();
  validateForm();

  successScreen.classList.add('hidden');
  uploadFormContainer.classList.remove('hidden');
});

// Inicia verificação da sessão
checkSession();
