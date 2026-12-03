/**
 * ImageProcessor - 图片处理模块
 * 负责渲染色块和处理图片导出
 */

// 画布尺寸上限：iOS Safari 在约 1670 万像素之后画布行为未定义（绘制失败 / 导出空白），
// 这里统一限制在 1600 万像素以内，超限时等比缩放。预览与导出共用同一套尺寸。
const MAX_CANVAS_AREA = 16000000;

function fitCanvasSize(srcWidth, srcHeight) {
  const area = srcWidth * srcHeight;
  if (!srcWidth || !srcHeight || area <= MAX_CANVAS_AREA) {
    return { width: srcWidth, height: srcHeight };
  }
  const scale = Math.sqrt(MAX_CANVAS_AREA / area);
  return {
    width: Math.max(1, Math.round(srcWidth * scale)),
    height: Math.max(1, Math.round(srcHeight * scale))
  };
}

// ===== 文本排版：颜色名称普遍比色号长，三种显示模式共用一套「换行 → 缩字号 → 省略号」降级逻辑 =====

// 驼峰拆词：LightGoldenrodYellow → ['Light','Goldenrod','Yellow']
// 不插入空格，保持现有紧凑驼峰风格，只在词边界断行
function splitCamelCase(name) {
  return name.replace(/([a-z])([A-Z])/g, '$1\u0000$2').split('\u0000');
}

// 贪心装行；maxLines 是软上限，最后一行吞掉剩余所有词，由 fitText 缩字号兜底
function wrapCamelText(ctx, text, maxWidth, maxLines) {
  const words = splitCamelCase(text);
  const lines = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (lines.length >= maxLines - 1) {
      // 已是最后一行：剩余的词全部并入，宽度交给 fitText 缩字号处理
      current += word;
      continue;
    }
    const candidate = current + word;
    if (current && ctx.measureText(candidate).width > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }

  if (current) lines.push(current);
  return lines.length ? lines : [text];
}

// 排版结果缓存：拖拽时每帧都会重排同一批名字，缓存后 measureText 只在首次调用
const FIT_CACHE = new Map();

// 把文本压进 maxWidth × maxHeight，返回 { lines, size, ok }
//   ① 单行放得下 → 原样
//   ② 按词换行（≤ maxLines 行）
//   ③ 等比缩字号（下限 minFontSize），缩后重排一次
//   ④ 仍放不下 → 单行 + 省略号，ok = false（调用方据此决定是否干脆不画）
function fitText(ctx, text, options) {
  const {
    maxWidth,
    maxHeight = Infinity,
    baseFontSize,
    maxLines = 1,
    minFontSize = 10,
    fontFamily = "'MiSans', monospace"
  } = options;

  const cacheKey = [
    text,
    Math.round(maxWidth),
    Math.round(baseFontSize),
    maxLines,
    maxHeight === Infinity ? 'inf' : Math.round(maxHeight)
  ].join('\u0000');

  let result = FIT_CACHE.get(cacheKey);
  if (!result) {
    result = computeFittedText(ctx, text, { maxWidth, maxHeight, baseFontSize, maxLines, minFontSize, fontFamily });
    if (FIT_CACHE.size > 300) FIT_CACHE.clear();
    FIT_CACHE.set(cacheKey, result);
  }

  ctx.font = `bold ${result.size}px ${fontFamily}`;
  return result;
}

function computeFittedText(ctx, text, { maxWidth, maxHeight, baseFontSize, maxLines, minFontSize, fontFamily }) {
  const apply = size => { ctx.font = `bold ${size}px ${fontFamily}`; };
  const widthOf = value => ctx.measureText(value).width;
  const widestOf = list => list.reduce((max, line) => Math.max(max, widthOf(line)), 0);

  let size = baseFontSize;
  apply(size);

  // ① 单行放得下（宽度和高度都必须满足，否则继续走换行/缩字号）
  if (widthOf(text) <= maxWidth && size <= maxHeight) {
    return { lines: [text], size, ok: true };
  }

  // ② 换行 → ③ 缩字号（最多 4 轮，每轮缩完重排一次）
  let lines = wrapCamelText(ctx, text, maxWidth, maxLines);

  for (let pass = 0; pass < 4; pass++) {
    const widest = widestOf(lines);
    const totalHeight = lines.length * size;

    if (widest <= maxWidth + 0.5 && totalHeight <= maxHeight + 0.5) {
      return { lines, size, ok: true };
    }

    const byWidth = widest > 0 ? maxWidth / widest : 1;
    const byHeight = maxHeight === Infinity ? 1 : maxHeight / totalHeight;
    const next = Math.max(minFontSize, size * Math.min(1, byWidth, byHeight));

    if (next >= size - 0.01) break;   // 已到最小字号，缩不动了

    size = next;
    apply(size);
    lines = wrapCamelText(ctx, text, maxWidth, maxLines);
  }

  // ④ 省略号兜底
  let cut = text;
  while (cut.length > 1 && widthOf(cut + '…') > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return { lines: [cut + '…'], size, ok: false };
}

class ImageProcessor {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.originalImage = null;
    this.colors = [];
    this.displayMode = 'vertical'; // vertical | edge
    this.edgePosition = 'right';
    this.blockSize = 150;
    this.showLabel = true;
    this.showColorName = false;
    this.colorNameLanguage = 'en';

    // ===== 移动端增强（桌面端保持默认值，行为与改动前完全一致）=====
    this.hitToleranceCss = 0;   // 命中容差（CSS 像素），0 = 精确命中
    this.dragFeedback = false;  // 拖动时高亮描边
    this.sizeMode = 'px';       // 'px' 绝对像素 | 'ratio' 短边占比
    this.blockRatio = 0.15;     // ratio 模式下的色块大小
    this.useRafDrag = false;    // 拖动时用 requestAnimationFrame 合并绘制
    
    // 拖拽状态（五个色块整体拖动）
    this.isDragging = false;
    this.dragOffsetX = 0;
    this.dragOffsetY = 0;
    this.initialPositions = [];
    
    // 色块位置数组（按模式独立存储）
    this.modePositions = {
      vertical: { positions: [], userHasCustom: false },
      grid: { positions: [], userHasCustom: false },
      edge: { positions: [], userHasCustom: false }
    };
    
    // 当前使用的位置引用
    this.blockPositions = [];
  }

  initCanvas(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.setupDragEvents();
  }

  setImage(img) {
    this.originalImage = img;
    if (!img) {
      // img为null时清空画布
      if (this.canvas) {
        const ctx = this.canvas.getContext('2d');
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      }
      this.blockPositions = [];
      this.colors = [];
      return;
    }
    if (this.canvas) {
      // 与 ImagePreview 使用同一套尺寸上限，避免超大图在移动端画布失效
      const size = fitCanvasSize(img.width, img.height);
      this.canvas.width = size.width;
      this.canvas.height = size.height;
      // 导入新图片时重置所有模式的用户自定义位置
      Object.keys(this.modePositions).forEach(mode => {
        this.modePositions[mode].userHasCustom = false;
        this.modePositions[mode].positions = [];
      });
      this.initBlockPositions();
    }
  }

  setColors(colors) {
    this.colors = colors;
    const modeData = this.modePositions[this.displayMode];

    // 方格模式固定渲染前 4 个颜色，位置数量也恒为 4；
    // 用 4 而不是 colors.length 判定，避免颜色多于 4 个时被误判为「数量变化」而重新布局
    const expectedCount = this.displayMode === 'grid'
      ? Math.min(4, colors.length)
      : colors.length;

    // 如果用户已自定义位置且颜色数量不变，不重置位置
    if (!modeData.userHasCustom || expectedCount !== modeData.positions.length) {
      if (this.displayMode === 'vertical' && modeData.positions.length > 0) {
        // 纵向模式：保持中心X和Y位置不变，重新计算位置
        const centerX = modeData.positions.reduce((sum, p) => sum + p.x + p.width / 2, 0) / modeData.positions.length;
        const centerY = modeData.positions.reduce((sum, p) => sum + p.y + p.height / 2, 0) / modeData.positions.length;
        const totalHeight = colors.length * this.blockSize;
        const newStartY = centerY - totalHeight / 2;
        
        this.blockPositions = [];
        colors.forEach((color, index) => {
          this.blockPositions.push({
            x: centerX - this.blockSize / 2,
            y: newStartY + index * this.blockSize,
            width: this.blockSize,
            height: this.blockSize
          });
        });
        modeData.positions = [...this.blockPositions];
      } else {
        this.initBlockPositions();
      }
    } else {
      // 使用保存的位置
      this.blockPositions = [...modeData.positions];
    }
  }

  setDisplayMode(mode) {
    // 切换模式前保存当前位置到对应模式
    this.modePositions[this.displayMode].positions = [...this.blockPositions];
    
    this.displayMode = mode;
    
    // 如果新模式已有保存的位置，加载它
    const modeData = this.modePositions[mode];
    if (modeData.positions.length > 0 && modeData.userHasCustom) {
      this.blockPositions = [...modeData.positions];
      this.render();
    } else {
      this.initBlockPositions();
    }
  }

  setEdgePosition(position) {
    const changed = this.edgePosition !== position;
    this.edgePosition = position;
    // 边缘模式的布局完全由 edgePosition 决定，必须重排，否则「上/下/左/右」按钮点了没反应
    if (changed && this.displayMode === 'edge') {
      this.updateEdgePositions();
      this.modePositions.edge.positions = this.blockPositions.map(p => ({ ...p }));
    }
  }

  setBlockSize(newSize) {
    // 计算当前整体中心位置
    const oldSize = this.blockSize;
    const oldPositions = [...this.blockPositions];
    
    // 计算中心位置
    let centerX = 0, centerY = 0;
    if (this.blockPositions.length > 0) {
      centerX = this.blockPositions.reduce((sum, p) => sum + p.x + p.width / 2, 0) / this.blockPositions.length;
      centerY = this.blockPositions.reduce((sum, p) => sum + p.y + p.height / 2, 0) / this.blockPositions.length;
    }
    
    this.blockSize = newSize;
    
    // 重新计算位置，保持中心不变
    if (this.displayMode === 'vertical') {
      // 纵向模式：保持中心Y不变
      const blockCount = this.blockPositions.length;
      const totalHeight = blockCount * this.blockSize;
      const newStartY = centerY - totalHeight / 2;
      
      this.blockPositions.forEach((pos, index) => {
        pos.width = this.blockSize;
        pos.height = this.blockSize;
        pos.x = oldPositions[index].x; // X位置不变
        pos.y = newStartY + index * this.blockSize;
      });
    } else if (this.displayMode === 'grid') {
      // 方格模式：保持中心位置不变
      const totalWidth = 2 * this.blockSize;
      const totalHeight = 2 * this.blockSize;
      const newStartX = centerX - totalWidth / 2;
      const newStartY = centerY - totalHeight / 2;
      
      this.blockPositions.forEach((pos, index) => {
        const row = Math.floor(index / 2);
        const col = index % 2;
        pos.width = this.blockSize;
        pos.height = this.blockSize;
        pos.x = newStartX + col * this.blockSize;
        pos.y = newStartY + row * this.blockSize;
      });
    } else if (this.displayMode === 'edge') {
      // 边缘模式：厚度 = blockSize，长度按颜色数均分
      this.updateEdgePositions();
    }

    // 尺寸被调整过就视为「已自定义布局」，否则后续 setColors() 会走 initBlockPositions()
    // 把方格/边缘模式的色块打回默认位置（例如调完大小再换排序，色块弹回左上角）
    const modeData = this.modePositions[this.displayMode];
    modeData.positions = this.blockPositions.map(p => ({ ...p }));
    modeData.userHasCustom = true;

    // 这里不再 render()：调用方（renderImage）会统一渲染，避免每次交互双倍全量重绘
  }

  // 色块尺寸的计量方式：'px'（桌面，绝对像素）或 'ratio'（移动，图片短边占比）
  setSizeMode(mode) {
    this.sizeMode = mode === 'ratio' ? 'ratio' : 'px';
  }

  // 按「图片短边占比」设置色块大小：同一比例在任何图片分辨率下屏幕观感一致，
  // 解决「150px 色块在 1200 宽图上是 46px、在 4000 宽手机照片上只有 14px」的问题
  setBlockRatio(ratio) {
    this.blockRatio = ratio;
    if (!this.canvas || !this.canvas.width || !this.canvas.height) return;
    const shortSide = Math.min(this.canvas.width, this.canvas.height);
    this.setBlockSize(Math.max(8, Math.round(shortSide * ratio)));
  }

  // 拖动时用 rAF 合并绘制（移动端）；桌面端仍走原来的同步 render
  scheduleRender() {
    if (this._renderScheduled) return;
    this._renderScheduled = true;
    const raf = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame
      : (callback) => setTimeout(callback, 16);
    raf(() => {
      this._renderScheduled = false;
      this.render();
    });
  }

  setShowLabel(show) {
    this.showLabel = show;
  }

  setShowColorName(show) {
    this.showColorName = show;
  }

  setColorNameLanguage(lang) {
    this.colorNameLanguage = lang;
  }

  // 绘制圆角矩形（可指定哪些角是圆角）
  fillRoundedRect(ctx, x, y, width, height, radius, options = {}) {
    const { topLeft = true, topRight = true, bottomRight = true, bottomLeft = true } = options;
    
    ctx.beginPath();
    
    // 从左上角开始
    if (topLeft) {
      ctx.moveTo(x + radius, y);
    } else {
      ctx.moveTo(x, y);
    }
    
    // 上边到右上角
    if (topRight) {
      ctx.lineTo(x + width - radius, y);
      ctx.arcTo(x + width, y, x + width, y + radius, radius);
    } else {
      ctx.lineTo(x + width, y);
    }
    
    // 右边到右下角
    if (bottomRight) {
      ctx.lineTo(x + width, y + height - radius);
      ctx.arcTo(x + width, y + height, x + width - radius, y + height, radius);
    } else {
      ctx.lineTo(x + width, y + height);
    }
    
    // 下边到左下角
    if (bottomLeft) {
      ctx.lineTo(x + radius, y + height);
      ctx.arcTo(x, y + height, x, y + height - radius, radius);
    } else {
      ctx.lineTo(x, y + height);
    }
    
    // 左边回到左上角
    if (topLeft) {
      ctx.lineTo(x, y + radius);
      ctx.arcTo(x, y, x + radius, y, radius);
    } else {
      ctx.lineTo(x, y);
    }
    
    ctx.closePath();
    ctx.fill();
  }

  // 初始化色块位置
  initBlockPositions() {
    if (!this.canvas || !this.colors.length) return;
    
    const imgWidth = this.canvas.width;
    const imgHeight = this.canvas.height;
    
    this.blockPositions = [];
    
    if (this.displayMode === 'vertical') {
      // 纵向模式：色块在图片左侧
      const startX = 10;
      const blockCount = this.colors.length;
      const totalHeight = blockCount * this.blockSize;
      const startY = Math.max(0, (imgHeight - totalHeight) / 2);
      
      this.colors.forEach((color, index) => {
        this.blockPositions.push({
          x: startX,
          y: startY + index * this.blockSize,
          width: this.blockSize,
          height: this.blockSize
        });
      });
    } else if (this.displayMode === 'grid') {
      // 方格模式：2x2布局，仅使用前4个颜色
      const gridColors = this.colors.slice(0, 4);
      const startX = 10;
      const startY = 10;
      
      gridColors.forEach((color, index) => {
        const row = Math.floor(index / 2);
        const col = index % 2;
        this.blockPositions.push({
          x: startX + col * this.blockSize,
          y: startY + row * this.blockSize,
          width: this.blockSize,
          height: this.blockSize
        });
      });
    } else {
      // 边缘模式
      this.updateEdgePositions();
    }
  }

  // 更新边缘位置
  updateEdgePositions() {
    if (!this.canvas) return;
    
    const imgWidth = this.canvas.width;
    const imgHeight = this.canvas.height;
    const isHorizontal = this.edgePosition === 'top' || this.edgePosition === 'bottom';
    
    let blockLen, blockThick, startX, startY;
    
    if (isHorizontal) {
      blockLen = imgWidth / this.colors.length;
      blockThick = this.blockSize;
      startX = 0;
      startY = this.edgePosition === 'top' ? 0 : imgHeight - blockThick;
    } else {
      blockLen = imgHeight / this.colors.length;
      blockThick = this.blockSize;
      startX = this.edgePosition === 'left' ? 0 : imgWidth - blockThick;
      startY = 0;
    }
    
    this.blockPositions = [];
    this.colors.forEach((color, index) => {
      if (isHorizontal) {
        this.blockPositions.push({
          x: index * blockLen,
          y: startY,
          width: blockLen,
          height: blockThick
        });
      } else {
        this.blockPositions.push({
          x: startX,
          y: index * blockLen,
          width: blockThick,
          height: blockLen
        });
      }
    });
  }

  // 设置拖拽事件（五个色块整体拖动）
  setupDragEvents() {
    if (!this.canvas) return;
    
    const getCanvasCoords = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const scaleX = this.canvas.width / rect.width;
      const scaleY = this.canvas.height / rect.height;
      return {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY
      };
    };
    

    this.canvas.addEventListener('mousedown', (e) => {
      // 边缘模式不允许拖动
      if (this.displayMode === 'edge') return;
      
      const coords = getCanvasCoords(e);
      const index = this.findBlockAt(coords.x, coords.y);
      if (index >= 0) {
        this.isDragging = true;
        this.dragOffsetX = coords.x - this.blockPositions[0].x;
        this.dragOffsetY = coords.y - this.blockPositions[0].y;
        // 保存初始位置用于计算相对偏移
        this.initialPositions = this.blockPositions.map(p => ({ x: p.x, y: p.y }));
        this.canvas.style.cursor = 'grabbing';
      }
    });
    
    this.canvas.addEventListener('mousemove', (e) => {
      if (this.isDragging) {
        const coords = getCanvasCoords(e);
        const deltaX = coords.x - this.dragOffsetX - this.initialPositions[0].x;
        const deltaY = coords.y - this.dragOffsetY - this.initialPositions[0].y;
        
        // 整体移动所有色块到任意位置
        this.blockPositions.forEach((pos, i) => {
          pos.x = this.initialPositions[i].x + deltaX;
          pos.y = this.initialPositions[i].y + deltaY;
        });

        this.clampToCanvas();
        if (this.useRafDrag) this.scheduleRender();
        else this.render();
      } else {
        if (this.displayMode !== 'vertical') {
          this.canvas.style.cursor = 'default';
          return;
        }
        const coords = getCanvasCoords(e);
        const index = this.findBlockAt(coords.x, coords.y);
        this.canvas.style.cursor = index >= 0 ? 'grab' : 'default';
      }
    });
    
    this.canvas.addEventListener('mouseup', () => {
      if (this.isDragging) {
        this.isDragging = false;
        // 保存拖拽后的位置到当前模式
        this.modePositions[this.displayMode].positions = [...this.blockPositions];
        this.modePositions[this.displayMode].userHasCustom = true;
        this.canvas.style.cursor = 'default';
      }
    });
    
    this.canvas.addEventListener('mouseleave', () => {
      if (this.isDragging) {
        this.isDragging = false;
        // 保存拖拽后的位置到当前模式
        this.modePositions[this.displayMode].positions = [...this.blockPositions];
        this.modePositions[this.displayMode].userHasCustom = true;
        this.canvas.style.cursor = 'default';
      }
    });

    // ===== 触摸事件支持（移动端） =====
    const getTouchCanvasCoords = (e) => {
      const touch = e.touches[0] || e.changedTouches[0];
      const rect = this.canvas.getBoundingClientRect();
      const scaleX = this.canvas.width / rect.width;
      const scaleY = this.canvas.height / rect.height;
      return {
        x: (touch.clientX - rect.left) * scaleX,
        y: (touch.clientY - rect.top) * scaleY
      };
    };

    this.canvas.addEventListener('touchstart', (e) => {
      // 边缘模式不允许拖动（移动端给出提示，避免用户以为坏了）
      if (this.displayMode === 'edge') {
        if (typeof this.onDragBlocked === 'function') this.onDragBlocked('edge');
        return;
      }
      
      const coords = getTouchCanvasCoords(e);
      const index = this.findBlockAt(coords.x, coords.y);
      if (index >= 0) {
        e.preventDefault(); // 防止页面滚动
        this.isDragging = true;
        this.dragOffsetX = coords.x - this.blockPositions[0].x;
        this.dragOffsetY = coords.y - this.blockPositions[0].y;
        this.initialPositions = this.blockPositions.map(p => ({ x: p.x, y: p.y }));
      }
    }, { passive: false });

    this.canvas.addEventListener('touchmove', (e) => {
      if (this.isDragging) {
        e.preventDefault(); // 防止页面滚动
        const coords = getTouchCanvasCoords(e);
        const deltaX = coords.x - this.dragOffsetX - this.initialPositions[0].x;
        const deltaY = coords.y - this.dragOffsetY - this.initialPositions[0].y;
        
        this.blockPositions.forEach((pos, i) => {
          pos.x = this.initialPositions[i].x + deltaX;
          pos.y = this.initialPositions[i].y + deltaY;
        });

        this.clampToCanvas();
        if (this.useRafDrag) this.scheduleRender();
        else this.render();
      }
    }, { passive: false });

    this.canvas.addEventListener('touchend', () => {
      if (this.isDragging) {
        this.isDragging = false;
        this.modePositions[this.displayMode].positions = [...this.blockPositions];
        this.modePositions[this.displayMode].userHasCustom = true;
      }
    });

    this.canvas.addEventListener('touchcancel', () => {
      if (this.isDragging) {
        this.isDragging = false;
        this.modePositions[this.displayMode].positions = [...this.blockPositions];
        this.modePositions[this.displayMode].userHasCustom = true;
      }
    });
  }

  // 查找命中哪个色块（画布坐标）
  // 命中容差：触摸设备上手指触点远大于色块，把命中盒向外扩 hitToleranceCss 个 CSS 像素；
  // 桌面端 hitToleranceCss 恒为 0，与改动前的精确矩形判定完全等价。
  findBlockAt(x, y) {
    let tolerance = 0;
    if (this.hitToleranceCss > 0 && this.canvas && this.canvas.width > 0) {
      const rect = this.canvas.getBoundingClientRect();
      const scale = rect.width > 0 ? rect.width / this.canvas.width : 1;
      tolerance = this.hitToleranceCss / (scale || 1);
    }

    for (let i = 0; i < this.blockPositions.length; i++) {
      const pos = this.blockPositions[i];
      if (x >= pos.x - tolerance && x <= pos.x + pos.width + tolerance &&
          y >= pos.y - tolerance && y <= pos.y + pos.height + tolerance) {
        return i;
      }
    }
    return -1;
  }

  // 拖拽时把色块整组约束在画布内，避免被拖出画布后无法再选中
  clampToCanvas() {
    if (!this.canvas || !this.blockPositions.length) return;

    const minX = Math.min(...this.blockPositions.map(p => p.x));
    const minY = Math.min(...this.blockPositions.map(p => p.y));
    const maxX = Math.max(...this.blockPositions.map(p => p.x + p.width));
    const maxY = Math.max(...this.blockPositions.map(p => p.y + p.height));

    let dx = 0;
    let dy = 0;
    if (minX < 0) dx = -minX;
    else if (maxX > this.canvas.width) dx = this.canvas.width - maxX;
    if (minY < 0) dy = -minY;
    else if (maxY > this.canvas.height) dy = this.canvas.height - maxY;

    if (dx || dy) {
      this.blockPositions.forEach(pos => {
        pos.x += dx;
        pos.y += dy;
      });
    }
  }

  render() {
    if (!this.canvas || !this.ctx || !this.originalImage) return;

    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.drawImage(this.originalImage, 0, 0, this.canvas.width, this.canvas.height);

    this.renderBlocks();
  }

  renderBlocks() {
    const { ctx, colors, blockSize, showColorName, colorNameLanguage, displayMode } = this;

    // 方格模式只使用前4个颜色
    const renderColors = displayMode === 'grid' ? colors.slice(0, 4) : colors;

    // 圆角半径（色块尺寸的12%）
    const cornerRadius = blockSize * 0.12;

    renderColors.forEach((color, index) => {
      const pos = this.blockPositions[index] || { x: 0, y: 0, width: blockSize, height: blockSize };
      const isFirst = index === 0;
      const isLast = index === renderColors.length - 1;

      // 确定哪些角需要圆角
      let roundedCorners = { topLeft: false, topRight: false, bottomRight: false, bottomLeft: false };

      if (displayMode === 'vertical') {
        // 纵向模式：顶部色块只有左上右上圆角，底部色块只有左下右下圆角
        if (isFirst) {
          roundedCorners = { topLeft: true, topRight: true, bottomRight: false, bottomLeft: false };
        } else if (isLast) {
          roundedCorners = { topLeft: false, topRight: false, bottomRight: true, bottomLeft: true };
        }
      } else if (displayMode === 'grid') {
        // 方格模式：2x2布局，外侧四角各只有一个圆角
        if (index === 0) {
          roundedCorners = { topLeft: true, topRight: false, bottomRight: false, bottomLeft: false };
        } else if (index === 1) {
          roundedCorners = { topLeft: false, topRight: true, bottomRight: false, bottomLeft: false };
        } else if (index === 2) {
          roundedCorners = { topLeft: false, topRight: false, bottomRight: false, bottomLeft: true };
        } else if (index === 3) {
          roundedCorners = { topLeft: false, topRight: false, bottomRight: true, bottomLeft: false };
        }
      }

      // 绘制色块（使用圆角矩形）
      ctx.fillStyle = color.hex;
      this.fillRoundedRect(ctx, pos.x, pos.y, pos.width, pos.height, cornerRadius, roundedCorners);

      // 绘制描边（移动端拖动时高亮，桌面端保持原样）
      const highlight = this.dragFeedback && this.isDragging;
      if (displayMode !== 'grid') {
        ctx.strokeStyle = highlight ? '#68bbff' : '#333';
        ctx.lineWidth = highlight ? 3 : 1;
        ctx.stroke();
      } else if (highlight) {
        ctx.strokeStyle = '#68bbff';
        ctx.lineWidth = 3;
        ctx.stroke();
      }

      // 颜色名称（中文去掉结尾的"色"字）；色号与名称现在是两个独立的开关
      let colorName = '';
      if (showColorName) {
        colorName = getColorName(color.hex, colorNameLanguage) || '';
        if (colorNameLanguage === 'cn' && colorName.endsWith('色')) {
          colorName = colorName.slice(0, -1);
        }
      }

      if (displayMode === 'vertical') {
        this.renderVerticalLabels(color, pos, colorName);
      } else if (displayMode === 'grid') {
        this.renderGridLabels(color, pos, colorName);
      } else {
        this.renderEdgeLabels(color, pos, colorName);
      }
    });
  }

  // 纵向模式：色号在色块右侧垂直居中，颜色名称在色号下方
  // 色号关闭时名称上移，直接占据色号的位置
  renderVerticalLabels(color, pos, colorName) {
    const { ctx, showLabel, canvas } = this;

    const centerY = pos.y + pos.height / 2;
    const fontSize = Math.max(24, pos.height / 3);
    const strokeWidth = Math.max(1, fontSize * 0.06);

    // 色块右侧空间不足时把文字退回到色块内部；若色块本身已超出画布宽度，
    // 则只保留原有色号绘制位置、不绘制名称，避免名称被画到画布外
    // （例如 400px 宽的图配 600px 色块）
    let labelX = pos.x + pos.width + 5;
    let maxWidth = canvas.width - labelX - 5;
    let canDrawName = true;

    if (maxWidth < Math.max(40, fontSize * 0.8)) {
      if (pos.x + pos.width > canvas.width) {
        canDrawName = false;
      } else {
        labelX = pos.x + Math.max(8, pos.width * 0.04);
        maxWidth = Math.max(20, pos.width - (labelX - pos.x) * 2);
      }
    }

    if (showLabel) {
      ctx.font = `bold ${fontSize}px 'MiSans', monospace`;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = strokeWidth;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.strokeText(color.hex, labelX, centerY);
      ctx.fillStyle = color.hex;
      ctx.fillText(color.hex, labelX, centerY);
    }

    if (!colorName || !canDrawName) return;

    const nameTop = showLabel ? centerY + fontSize / 2 + 5 : centerY - fontSize / 2;
    // 必须用真实的剩余高度约束字号，否则贴近画布底边的色块会把名称压出画布
    const spaceBelow = canvas.height - nameTop - 5;
    if (spaceBelow < 10) return;

    const fitted = fitText(ctx, colorName, {
      maxWidth: maxWidth,
      maxHeight: spaceBelow,
      baseFontSize: fontSize,
      maxLines: 2,
      minFontSize: 10
    });

    // 最后一道保险：按真实墨迹再收紧一次字号。
    // canvas 的 middle 基线按「字体框」居中，与墨迹并不对称（MiSans 拉丁部分的下降部偏深），
    // 因此 fitText 的行高判据成立时墨迹仍可能越过画布底边。
    const limitBottom = canvas.height - 1;
    let size = fitted.size;
    const lines = fitted.lines;

    for (let guard = 0; guard < 3; guard++) {
      ctx.font = `bold ${size}px 'MiSans', monospace`;
      const metrics = ctx.measureText(lines[lines.length - 1]);
      const descent = typeof metrics.actualBoundingBoxDescent === 'number'
        ? metrics.actualBoundingBoxDescent
        : size * 0.35;
      const inkBottom = nameTop + (lines.length - 1) * size + size / 2 + descent;
      if (inkBottom <= limitBottom) break;

      const allowed = limitBottom - nameTop;
      const next = Math.max(10, allowed / ((lines.length - 1) + 0.5 + descent / size));
      if (next >= size - 0.5) break;
      size = next;
    }

    ctx.font = `bold ${size}px 'MiSans', monospace`;
    ctx.strokeStyle = '#000';
    ctx.lineWidth = Math.max(1, size * 0.06);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    lines.forEach((line, index) => {
      const y = nameTop + size / 2 + index * size;
      ctx.strokeText(line, labelX, y);
      ctx.fillStyle = color.hex;
      ctx.fillText(line, labelX, y);
    });
  }

  // 方格模式：颜色名称在色块左上角（可换行），色号沿底边居中并自适应宽度
  renderGridLabels(color, pos, colorName) {
    const { ctx, showLabel } = this;

    const nameOffset = pos.width * 0.05;
    const nameFontSize = pos.width / 5;
    const nameX = pos.x + nameOffset;
    const maxNameWidth = pos.width - nameOffset * 2;

    if (colorName) {
      const fitted = fitText(ctx, colorName, {
        maxWidth: maxNameWidth,
        // 色号占住底部，名称最多用上方 55% 的高度；色号关闭时可用到 90%
        maxHeight: pos.height * (showLabel ? 0.55 : 0.9),
        baseFontSize: nameFontSize,
        maxLines: 3,
        minFontSize: 10
      });

      ctx.strokeStyle = '#000';
      ctx.lineWidth = Math.max(1, fitted.size * 0.08);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';

      fitted.lines.forEach((line, index) => {
        const y = pos.y + nameOffset + index * fitted.size;
        ctx.strokeText(line, nameX, y);
        ctx.fillStyle = color.hex;
        ctx.fillText(line, nameX, y);
      });
    }

    if (!showLabel) return;

    // 绘制色号（沿底边居中，7个字符宽度为色块的4/5）
    const hexTargetWidth = pos.width * 0.8;
    ctx.font = `bold 24px 'MiSans', monospace`;
    const baseWidth = ctx.measureText(color.hex).width;
    const hexFontSize = Math.floor(24 * hexTargetWidth / baseWidth);
    const hexActualFontSize = Math.max(12, hexFontSize);

    ctx.font = `bold ${hexActualFontSize}px 'MiSans', monospace`;
    const outerStrokeWidth = Math.max(1, hexActualFontSize * 0.08);
    const innerStrokeWidth = outerStrokeWidth / 2;

    const hexX = pos.x + pos.width / 2;
    const hexY = pos.y + pos.height - nameOffset;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';

    // 外层描边（LightGray或白色）
    const outerStrokeColor = color.hex.toUpperCase() === '#D3D3D3' ? '#fff' : '#D3D3D3';
    ctx.strokeStyle = outerStrokeColor;
    ctx.lineWidth = outerStrokeWidth;
    ctx.strokeText(color.hex, hexX, hexY);

    // 内层描边（黑色）
    ctx.strokeStyle = '#000';
    ctx.lineWidth = innerStrokeWidth;
    ctx.strokeText(color.hex, hexX, hexY);

    // 字体颜色与色块颜色相同
    ctx.fillStyle = color.hex;
    ctx.fillText(color.hex, hexX, hexY);
  }

  // 边缘模式：色号在靠边 1/3 处，颜色名称在内侧 1/3 处
  // 名称被限制在本色块可用长度内（左/右 = 色块高，上/下 = 色块宽），
  // 缩到最小可读字号仍放不下就不绘制，避免压成一片糊
  renderEdgeLabels(color, pos, colorName) {
    const { ctx, showLabel, edgePosition } = this;

    const isVerticalLabel = edgePosition === 'left' || edgePosition === 'right';
    const shortSide = Math.min(pos.width, pos.height);
    const fontSize = Math.max(10, shortSide / 3);
    const strokeWidth = Math.max(1, fontSize * 0.06);

    if (isVerticalLabel) {
      const isRight = edgePosition === 'right';

      ctx.save();
      ctx.translate(pos.x + pos.width / 2, pos.y + pos.height / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // right 模式：色号在右1/3处，颜色名称在左1/3处（从边缘向内1/3）
      // left 模式：色号在左1/3处，颜色名称在右1/3处
      const hexY = isRight ? pos.width / 6 : -pos.width / 6;
      const nameY = isRight ? -pos.width / 6 : pos.width / 6;

      if (showLabel) {
        ctx.font = `bold ${fontSize}px 'MiSans', monospace`;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = strokeWidth;
        ctx.strokeText(color.hex, 0, hexY);
        ctx.strokeStyle = '#000';
        ctx.strokeText(color.hex, 0, hexY);
        ctx.fillStyle = color.hex;
        ctx.fillText(color.hex, 0, hexY);
      }

      if (colorName) {
        const fitted = fitText(ctx, colorName, {
          maxWidth: Math.max(20, pos.height - 10),
          maxHeight: Math.max(fontSize, pos.width),
          baseFontSize: fontSize,
          maxLines: 1,
          minFontSize: 10
        });

        if (fitted.ok) {
          const line = fitted.lines[0];
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = Math.max(1, fitted.size * 0.06);
          ctx.strokeText(line, 0, showLabel ? nameY : 0);
          ctx.strokeStyle = '#000';
          ctx.strokeText(line, 0, showLabel ? nameY : 0);
          ctx.fillStyle = color.hex;
          ctx.fillText(line, 0, showLabel ? nameY : 0);
        }
      }

      ctx.restore();
    } else {
      const isBottom = edgePosition === 'bottom';
      const centerX = pos.x + pos.width / 2;

      const hexY = isBottom ? pos.y + pos.height * 2 / 3 : pos.y + pos.height / 3;
      const nameY = isBottom ? pos.y + pos.height / 3 : pos.y + pos.height * 2 / 3;

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (showLabel) {
        ctx.font = `bold ${fontSize}px 'MiSans', monospace`;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = strokeWidth;
        ctx.strokeText(color.hex, centerX, hexY);
        ctx.strokeStyle = '#000';
        ctx.strokeText(color.hex, centerX, hexY);
        ctx.fillStyle = color.hex;
        ctx.fillText(color.hex, centerX, hexY);
      }

      if (colorName) {
        const fitted = fitText(ctx, colorName, {
          // 限制在本色块宽度内，避免名称压到相邻色块上
          maxWidth: Math.max(20, pos.width - 6),
          maxHeight: pos.height,
          baseFontSize: fontSize,
          maxLines: 1,
          minFontSize: 10
        });

        if (fitted.ok) {
          const line = fitted.lines[0];
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = Math.max(1, fitted.size * 0.06);
          ctx.strokeText(line, centerX, showLabel ? nameY : pos.y + pos.height / 2);
          ctx.strokeStyle = '#000';
          ctx.strokeText(line, centerX, showLabel ? nameY : pos.y + pos.height / 2);
          ctx.fillStyle = color.hex;
          ctx.fillText(line, centerX, showLabel ? nameY : pos.y + pos.height / 2);
        }
      }
    }
  }

  exportToDataUrl(format = 'image/jpeg') {
    if (!this.canvas) return null;
    if (format === 'image/png') {
      return this.canvas.toDataURL('image/png');
    }
    return this.canvas.toDataURL('image/jpeg', 0.95);
  }

  getImageSize() {
    if (!this.originalImage) return { width: 0, height: 0 };
    return {
      width: this.originalImage.width,
      height: this.originalImage.height
    };
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ImageProcessor;
}
