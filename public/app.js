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
// Ele só é revelado quando a página é aberta em um dispositivo desktop e não
// veio de um QR Code.
const openedFromQrCode = new URLSearchParams(window.location.search).get('source') === 'qr';
const userAgent = navigator.userAgent || '';
const isMobileDevice =
  navigator.userAgentData?.mobile === true ||
  /Android|iPhone|iPad|iPod|IEMobile|Opera Mini/i.test(userAgent) ||
  (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1) ||
  (window.matchMedia('(pointer: coarse)').matches && window.matchMedia('(max-width: 900px)').matches);
const shouldShowQrCode = !openedFromQrCode && !isMobileDevice;

if (qrCodeCard && shouldShowQrCode) {
  qrCodeCard.classList.remove('hidden');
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

function handleIncomingFiles(fileList, inputElement) {
  const files = Array.from(fileList);
  inputElement.value = '';
  if (!files.length) return;

  const problems = [];
  const valid = [];
  files.forEach((file) => {
    if (!isAcceptedImage(file)) {
      problems.push(`"${file.name || 'arquivo'}" não é uma foto aceita (use JPEG, PNG, WebP ou HEIC).`);
    } else if (file.size > MAX_FILE_SIZE_BYTES) {
      problems.push(`"${file.name || 'foto'}" tem ${formatMb(file.size)} MB; o limite é ${formatMb(MAX_FILE_SIZE_BYTES)} MB por foto.`);
    } else {
      valid.push(file);
    }
  });

  const remainingSlots = MAX_PHOTOS - selectedFiles.length;
  if (valid.length > remainingSlots) {
    problems.push(`Foram adicionadas apenas ${Math.max(remainingSlots, 0)} foto(s) para respeitar o limite de ${MAX_PHOTOS}.`);
  }

  valid.slice(0, Math.max(remainingSlots, 0)).forEach((file) => {
    selectedFiles.push(file);
    previewUrls.set(file, URL.createObjectURL(file));
  });

  if (problems.length) showError(problems.join(' '));
  else clearError();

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
  const atLimit = selectedFiles.length >= MAX_PHOTOS;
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

  submitBtn.disabled = isSubmitting || !(hasName && hasWorkplace && hasPhotos);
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
