/**
 * ColorPhoto - Main Renderer
 * 主渲染进程入口文件（Web/Docker 版本）
 */

// 全局状态
const appState = {
  originalImage: null,
  processedImage: null,
  extractedColors: [],
  allExtractedColors: [],
  displayMode: 'vertical',
  edgePosition: 'right',
  colorCount: 5,
  colorSort: 'brightness',
  showLabel: true,
  showColorName: false,
  colorNameLanguage: 'en',
  firstTimeShowColorName: true,  // 首次显示颜色名称标志
  blockSize: 150,                // 桌面：绝对像素
  blockRatio: 0.15,              // 移动：图片短边占比
  sizeMode: 'px',                // 'px' | 'ratio'，由 UI 模式在启动时决定
  exifData: null,
  originalFileName: null,
  // 每个模式独立的颜色排序状态
  modeColors: {
    vertical: [],
    grid: [],
    edge: []
  },
  // 队列相关状态
  imageQueue: [],
  currentQueueIndex: -1
};

// 颜色提取恒取 5 个：母集合必须固定为 5，否则「先切 3 色再导入新图」会让母集合只剩 3 个，
// 之后切回 5 个颜色时无法恢复（侧边栏与色块都会缺色）。显示数量只在这一层裁剪。
const EXTRACT_COLOR_COUNT = 5;

// 组件实例
let colorExtractor;
let imageProcessor;
let exifHandler;
let imagePreview;
let controlPanel;

// 切图竞态保护：只有最后一次切换的加载结果会被渲染
let loadToken = 0;

// 初始化应用
document.addEventListener('DOMContentLoaded', async () => {
  console.log('ColorPhoto initializing...');
  initComponents();
  setupCallbacks();
  applyUIMode();
  console.log('ColorPhoto initialized');
});

// 按 UI 模式启用移动端增强；桌面端直接返回，所有行为与改动前一致
function applyUIMode() {
  const isMobile = !!(window.ColorPhotoUI && window.ColorPhotoUI.mode === 'mobile');
  if (!isMobile) return;

  appState.sizeMode = 'ratio';
  imageProcessor.setSizeMode('ratio');
  imageProcessor.hitToleranceCss = 22;   // 手指触点远大于色块，命中盒外扩 22px
  imageProcessor.dragFeedback = true;
  imageProcessor.useRafDrag = true;
  imageProcessor.onDragBlocked = () => showToast('边缘模式不支持拖动，请切换到纵向或方格');

  const slider = document.getElementById('blockSizeSlider');
  if (slider) {
    slider.min = 8;
    slider.max = 40;
    slider.step = 1;
    slider.value = Math.round(appState.blockRatio * 100);
  }

  const valueLabel = document.getElementById('blockSizeValue');
  if (valueLabel) valueLabel.textContent = Math.round(appState.blockRatio * 100) + '%';

  if (controlPanel) controlPanel.blockSizeUnit = '%';
}

let toastTimer = null;

function showToast(message) {
  const toast = document.getElementById('mobileToast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2400);
}

// 初始化组件
function initComponents() {
  colorExtractor = new ColorExtractor(EXTRACT_COLOR_COUNT);
  imageProcessor = new ImageProcessor();
  imageProcessor.initCanvas(document.getElementById('previewCanvas'));
  exifHandler = new ExifHandler();
  imagePreview = new ImagePreview('previewCanvas', 'colorBlocks');
  controlPanel = new ControlPanel();
  
  // 拖拽区域组件
  const dropZone = new DropZone('dropZone', {
    onFileSelect: handleDropZoneFileSelect
  });
}

// 图片类型白名单
const IMAGE_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png'];

// 统一把 File 列表读成 dataUrl（Promise.all 保证顺序，避免 FileReader 回调乱序）
function filesToDataUrls(files) {
  return Promise.all(files.map(file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => resolve({ name: file.name, dataUrl: event.target.result });
    reader.onerror = () => reject(new Error('读取失败: ' + file.name));
    reader.readAsDataURL(file);
  })));
}

// 处理拖拽区域的文件选择（单文件 / 多文件统一入队，不再覆盖已有队列）
async function handleDropZoneFileSelect(fileOrFiles) {
  const list = Array.isArray(fileOrFiles) ? fileOrFiles : [fileOrFiles];
  const files = list.filter(file => file && IMAGE_MIME_TYPES.includes(file.type));
  if (files.length === 0) return;

  try {
    addFilesToQueue(await filesToDataUrls(files));
  } catch (error) {
    console.error('Error reading file:', error);
    alert('读取文件失败: ' + error.message);
  }
}

// 从母集合重新派生画布色块与侧边栏颜色。
// 「数量」和「排序」两个维度都必须以 appState.allExtractedColors 为唯一数据源，
// 否则一经过滤或排序就丢失原始信息，导致切回 5 个或切回「按提取顺序」时无法恢复。
function applyColorSelection() {
  if (appState.allExtractedColors.length === 0) return;

  const sorted = colorExtractor.sortColors(appState.allExtractedColors, appState.colorSort);
  const sidebar = sorted.slice(0, 5);            // 侧边栏固定展示 5 个颜色
  // 3 个时取中间三个（保持原有语义），其余情况取前 N 个
  const canvas = appState.colorCount === 3 ? sidebar.slice(1, 4) : sidebar.slice(0, appState.colorCount);

  appState.extractedColors = canvas;
  appState.modeColors[appState.displayMode] = [...canvas];
  // 方格模式固定渲染前 4 个颜色：传给处理器的颜色数量必须与色块布局一致，
  // 否则 setColors() 判定为「数量变化」而重新布局，把用户调整过的位置打回默认
  const processorColors = appState.displayMode === 'grid' ? canvas.slice(0, 4) : canvas;
  imageProcessor.setColors(processorColors);
  imagePreview.setColors(sidebar);
  controlPanel.setColors(sidebar);
  renderImage();
}

// 设置回调函数
function setupCallbacks() {
  controlPanel.setCallback('onImport', handleImport);
  controlPanel.setCallback('onExport', handleExport);
  
  controlPanel.setCallback('onDisplayModeChange', (mode) => {
    // 保存当前模式的颜色排序
    appState.modeColors[appState.displayMode] = [...appState.extractedColors];
    
    appState.displayMode = mode;
    imageProcessor.setDisplayMode(mode);
    
    // 如果该模式已有保存的颜色排序，使用它；否则使用默认排序
    const savedColors = appState.modeColors[mode];
    const defaultSortedColors = colorExtractor.sortColors(appState.allExtractedColors, appState.colorSort);
    const displayColors = savedColors.length > 0 ? savedColors : defaultSortedColors;
    
    // 方格模式始终使用前4个颜色
    if (mode === 'grid') {
      const gridColors = displayColors.slice(0, 4);
      imageProcessor.setColors(gridColors);
      // 侧边栏显示全部5个颜色
      imagePreview.setColors(displayColors.slice(0, 5));
      controlPanel.setColors(displayColors.slice(0, 5));
    } else {
      const limitedColors = mode === 'vertical' && appState.colorCount < 5 
        ? displayColors.slice(0, appState.colorCount) 
        : displayColors;
      appState.extractedColors = limitedColors;
      imageProcessor.setColors(limitedColors);
      // 侧边栏显示全部5个颜色
      imagePreview.setColors(displayColors.slice(0, 5));
      controlPanel.setColors(displayColors.slice(0, 5));
    }
    renderImage();
  });
  
  controlPanel.setCallback('onEdgePositionChange', (position) => {
    appState.edgePosition = position;
    imageProcessor.setEdgePosition(position);
    renderImage();
  });
  
  controlPanel.setCallback('onColorCountChange', (count) => {
    // 只改变显示数量，不改变提取数量，保证母集合恒为 5 个、数量切换可逆
    appState.colorCount = count;
    applyColorSelection();
  });
  
  controlPanel.setCallback('onBlockSizeChange', (size) => {
    if (appState.sizeMode === 'ratio') {
      appState.blockRatio = size / 100;   // 移动端滑块单位是百分比
    } else {
      appState.blockSize = size;
    }
    renderImage();
  });
  
  controlPanel.setCallback('onColorSortChange', (sortType) => {
    appState.colorSort = sortType;
    applyColorSelection();
  });
  
  controlPanel.setCallback('onShowLabelChange', (show) => {
    appState.showLabel = show;
    imageProcessor.setShowLabel(show);
    renderImage();
  });
  
  controlPanel.setCallback('onShowColorNameChange', (show) => {
    appState.showColorName = show;
    imageProcessor.setShowColorName(show);
    // 首次开启颜色名称时，自动设置为英文
    if (show && appState.firstTimeShowColorName) {
      appState.firstTimeShowColorName = false;
      appState.colorNameLanguage = 'en';
      imageProcessor.setColorNameLanguage('en');
      // 更新 UI：勾选英文开关
      const langToggle = document.getElementById('colorNameLangSelect');
      if (langToggle) langToggle.checked = true;
    }
    renderImage();
  });
  
  controlPanel.setCallback('onColorNameLangChange', (lang) => {
    appState.colorNameLanguage = lang;
    imageProcessor.setColorNameLanguage(lang);
    renderImage();
  });
  
  imagePreview.setOnColorsChange((colors) => {
    appState.extractedColors = colors;
    // 直接更新 colors，不调用 setColors 以避免重置位置
    imageProcessor.colors = colors.slice(0, appState.colorCount);
    // 侧边栏显示全部5个颜色（保持用户拖动后的顺序）
    imagePreview.setColors(colors.slice(0, 5));
    controlPanel.setColors(colors);
    renderImage();
  });
}

// 重新提取颜色
async function reExtractColors() {
  const canvas = imagePreview.getCanvas();
  if (!canvas) return;
  
  const imageData = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const colors = colorExtractor.extract(imageData);
  appState.allExtractedColors = colors;
  
  const displayColors = colorExtractor.sortColors(colors, appState.colorSort);
  const limitedColors = displayColors.slice(0, appState.colorCount);
  
  appState.extractedColors = limitedColors;
  imageProcessor.setColors(limitedColors);
  imagePreview.setColors(limitedColors);
  controlPanel.setColors(limitedColors);
  renderImage();
}

// 处理图片导入（浏览器模式：使用 <input type="file">）
async function handleImport() {
  try {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png';
    input.multiple = true;

    input.onchange = async (e) => {
      const files = Array.from(e.target.files).filter(f => IMAGE_MIME_TYPES.includes(f.type));
      if (files.length === 0) return;

      try {
        addFilesToQueue(await filesToDataUrls(files));
      } catch (error) {
        console.error('Error importing image:', error);
        alert('导入图片失败: ' + error.message);
      }
    };

    input.click();
  } catch (error) {
    console.error('Error importing image:', error);
    alert('导入图片失败: ' + error.message);
  }
}

// 渲染图片
function renderImage() {
  imageProcessor.setEdgePosition(appState.edgePosition);
  if (appState.sizeMode === 'ratio') {
    imageProcessor.setBlockRatio(appState.blockRatio);
  } else {
    imageProcessor.setBlockSize(appState.blockSize);
  }
  imageProcessor.setShowLabel(appState.showLabel);
  imageProcessor.setShowColorName(appState.showColorName);
  imageProcessor.setColorNameLanguage(appState.colorNameLanguage);
  imageProcessor.render();
}

// 浏览器端保存文件（使用 <a download>）
function saveFileBrowser(dataUrl, filename) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// 处理导出（浏览器模式：使用 <a download> 触发下载）
async function handleExport() {
  try {
    // 根据原始文件类型决定导出格式
    const isPng = appState.originalFileName && 
      appState.originalFileName.toLowerCase().endsWith('.png');
    
    // PNG 使用无损导出，JPEG 使用 95% 质量
    let exportData = imageProcessor.exportToDataUrl(isPng ? 'image/png' : 'image/jpeg');
    
    // 仅 JPEG 嵌入 EXIF
    if (!isPng && appState.exifData && typeof piexif !== 'undefined') {
      console.log('Attempting to embed EXIF...');
      exportData = exifHandler.embedExif(exportData, appState.exifData);
      console.log('EXIF embedded successfully');
    }
    
    const originalName = appState.originalFileName || 'image.jpg';
    const baseName = originalName.replace(/\.[^.]+$/, '');
    const ext = isPng ? '.png' : '.jpg';
    const defaultName = baseName + '_colored' + ext;
    
    // 浏览器下载
    saveFileBrowser(exportData, defaultName);
  } catch (error) {
    console.error('Error exporting image:', error);
    alert('导出图片失败: ' + error.message);
  }
}

// 处理关于按钮
const aboutBtn = document.getElementById('aboutBtn');
const modal = document.getElementById('aboutModal');
const closeBtn = document.getElementById('closeModal');

if (aboutBtn && modal && closeBtn) {
  aboutBtn.addEventListener('click', () => {
    modal.style.display = 'block';
  });

  closeBtn.addEventListener('click', () => {
    modal.style.display = 'none';
  });

  window.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.style.display = 'none';
    }
  });

  // 处理弹窗中的链接点击，在新标签页打开
  modal.addEventListener('click', (e) => {
    if (e.target.tagName === 'A') {
      e.preventDefault();
      const href = e.target.getAttribute('href');
      if (href) {
        window.open(href, '_blank');
      }
    }
  });
}

// 处理文件拖入窗口
document.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.stopPropagation();
});

document.addEventListener('drop', (e) => {
  e.preventDefault();
  e.stopPropagation();
  
  const files = Array.from(e.dataTransfer.files).filter(f => 
    f.type === 'image/jpeg' || f.type === 'image/jpg' || f.type === 'image/png'
  );
  
  if (files.length > 0) {
    addFilesToQueue(files);
  }
});

// ========== 队列功能 ==========

// 性能优化：EXIF数据缓存（避免重复读取）
const exifCache = new Map();

// 性能优化：图片数据URL缓存
const dataUrlCache = new Map();

// 添加文件到队列（支持 File 对象或已有 dataUrl 的对象）
// 语义：追加而不是覆盖；入队完成后总是切换到本次导入的第一张。
function addFilesToQueue(files) {
  const totalFiles = files.length;
  if (totalFiles === 0) return;

  const startIndex = appState.imageQueue.length;
  let loadedCount = 0;

  const onItemReady = (name, dataUrl) => {
    appState.imageQueue.push({ name: name, dataUrl: dataUrl, exifData: null, colors: [] });
    loadedCount++;
    if (loadedCount !== totalFiles) return;

    document.getElementById('queuePanel').style.display =
      appState.imageQueue.length > 1 ? 'flex' : 'none';
    updateQueuePanel();
    loadQueueImageFromQueue(startIndex);
  };

  files.forEach(file => {
    // 已有 dataUrl（来自文件对话框 / 拖拽读取），直接入队
    if (file.dataUrl) {
      onItemReady(file.name, file.dataUrl);
      return;
    }

    // File 对象：自行读取
    const reader = new FileReader();
    reader.onload = (e) => onItemReady(file.name, e.target.result);
    reader.readAsDataURL(file);
  });
}

// 从队列加载图片（浏览器模式：使用 exifHandler.extractFromDataUrl）
async function loadQueueImageFromQueue(index) {
  if (index < 0 || index >= appState.imageQueue.length) return;
  const token = ++loadToken;
  
  const item = appState.imageQueue[index];
  appState.currentQueueIndex = index;
  
  try {
    // 性能优化：使用EXIF缓存，避免重复读取
    let exifData;
    const cacheKey = item.name;
    if (exifCache.has(cacheKey)) {
      exifData = exifCache.get(cacheKey);
    } else {
      // 浏览器端 EXIF 提取：PNG 不支持标准 EXIF
      const isPng = item.name && item.name.toLowerCase().endsWith('.png');
      exifData = isPng ? null : await exifHandler.extractFromDataUrl(item.dataUrl);
      exifCache.set(cacheKey, exifData);
    }
    item.exifData = exifData;
    appState.exifData = exifData;
    appState.originalFileName = item.name;
    
    await imagePreview.loadImage(item.dataUrl);
    if (token !== loadToken) return;   // 已被更新的一次切换取代，放弃本次渲染
    const canvas = imagePreview.getCanvas();
    const imageData = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    const colors = colorExtractor.extract(imageData);
    
    item.colors = colors;
    appState.allExtractedColors = colors;
    
    appState.modeColors = { vertical: [], grid: [], edge: [] };
    imageProcessor.setImage(imagePreview.getImage());
    // 与「数量 / 排序」切换共用同一套派生逻辑，避免导入路径与切换路径显示不一致
    applyColorSelection();
    controlPanel.setExportEnabled(true);
    
    document.getElementById('dropZone').style.display = 'none';
    imagePreview.show();
    
    document.getElementById('queuePanel').style.display = 
      appState.imageQueue.length > 1 ? 'flex' : 'none';
    
    updateQueuePanel();
    renderImage();
    
    // 性能优化：预加载相邻图片
    preloadAdjacentImages(index);
  } catch (error) {
    console.error('Error loading queue image:', error);
  }
}

// 更新队列面板
function updateQueuePanel() {
  const queueList = document.getElementById('queueList');
  if (!queueList) return;
  
  queueList.innerHTML = '';
  appState.imageQueue.forEach((item, index) => {
    const div = document.createElement('div');
    div.className = 'queue-item' + (index === appState.currentQueueIndex ? ' active' : '');
    div.onclick = () => loadQueueImageFromQueue(index);
    
    const img = document.createElement('img');
    img.src = item.dataUrl;
    div.appendChild(img);
    queueList.appendChild(div);
  });
}

// 重置到初始状态
function resetToInitialState() {
  console.log('Resetting to initial state...');
  appState.originalImage = null;
  appState.processedImage = null;
  appState.extractedColors = [];
  appState.allExtractedColors = [];
  appState.exifData = null;
  appState.originalFileName = null;
  appState.currentQueueIndex = -1;
  appState.imageQueue = [];
  appState.modeColors = { vertical: [], grid: [], edge: [] };
  
  // 重置图像处理器
  if (imageProcessor) {
    imageProcessor.setImage(null);
  }
  
  // 隐藏图像预览
  if (imagePreview) {
    imagePreview.hide();
  }
  
  // 重置控制面板
  if (controlPanel) {
    controlPanel.setExportEnabled(false);
    controlPanel.setColors([]);
  }
  
  // 显示拖拽区域
  const dropZone = document.getElementById('dropZone');
  if (dropZone) {
    dropZone.style.display = 'flex';
  }
  
  // 隐藏队列面板
  const queuePanel = document.getElementById('queuePanel');
  if (queuePanel) {
    queuePanel.style.display = 'none';
  }
  
  // 隐藏预览容器
  const previewContainer = document.getElementById('previewContainer');
  if (previewContainer) {
    previewContainer.style.display = 'none';
  }
  
  // 清除颜色块
  const colorBlocks = document.getElementById('colorBlocks');
  if (colorBlocks) {
    colorBlocks.innerHTML = '';
  }
  
  // 重置画布
  const canvas = document.getElementById('previewCanvas');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  
  // 性能优化：清理缓存（释放内存）
  exifCache.clear();
  dataUrlCache.clear();
  
  console.log('Reset complete');
}

// 关闭按钮处理
function handleClose() {
  console.log('Close button clicked, currentQueueIndex:', appState.currentQueueIndex);
  if (appState.currentQueueIndex === -1) return;
  
  const removedIndex = appState.currentQueueIndex;
  console.log('Removing image at index:', removedIndex, 'from queue of', appState.imageQueue.length);
  
  // 从队列中移除当前图片
  appState.imageQueue.splice(removedIndex, 1);
  
  if (appState.imageQueue.length === 0) {
    // 队列为空，重置到初始状态
    console.log('Queue empty, resetting to initial state');
    resetToInitialState();
  } else {
    // 队列中还有图片，加载下一张
    console.log('Queue has', appState.imageQueue.length, 'images remaining');
    
    // 如果移除的是最后一个，调整索引
    if (removedIndex >= appState.imageQueue.length) {
      appState.currentQueueIndex = appState.imageQueue.length - 1;
    } else {
      // 否则保持当前索引（指向下一个图片）
      appState.currentQueueIndex = removedIndex;
    }
    
    loadQueueImageFromQueue(appState.currentQueueIndex);
  }
  
  // 更新队列面板显示
  const queuePanel = document.getElementById('queuePanel');
  if (queuePanel) {
    queuePanel.style.display = appState.imageQueue.length > 1 ? 'flex' : 'none';
  }
  updateQueuePanel();
}

// 性能优化：预加载相邻图片
function preloadAdjacentImages(currentIndex) {
    const preloadRange = 1; // 预加载前后各1张
    for (let i = currentIndex - preloadRange; i <= currentIndex + preloadRange; i++) {
        if (i >= 0 && i < appState.imageQueue.length && i !== currentIndex) {
            const item = appState.imageQueue[i];
            if (!item.preloadedImage) {
                const img = new Image();
                img.src = item.dataUrl;
                // 必须持有引用，否则 Image 对象会被 GC 回收，预加载等于没做
                item.preloadedImage = img;
            }
        }
    }
}

// 绑定关闭按钮
document.getElementById('closeBtn').addEventListener('click', handleClose);
