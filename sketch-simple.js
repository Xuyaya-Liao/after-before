// ===== 物品（class）=====
// class 必须写在 stages 前面：stages 一创建就会运行 new Item(...)，class 不会被提升。

// 六个时钟模型
let clocks = [];
let clockPickModels = [];

// 玩家在每个阶段选中的物品。null 表示这个阶段还没选
let chosen = [null, null, null, null, null];

// 现在显示哪个画面
let view = "orbit";
// 当前stage
let activeStage = 0;
// 鼠标下面是第几颗球
let hovered = 0;

// 三台相机：金鱼背景、轨道、选择
let fishCam;
let orbitCam;
let choiceCam;

// 轨道相机：zoom 是滚轮调的距离倍数，lookX / lookY 是相机现在的偏移
let zoom = 1.5;
let lookX = 0;
let lookY = 0;

// 金鱼：模型只加载一份，所有鱼共用；fishes 装着每一只在游的鱼
let fishBody;
let fishTail;
let fishBodyPick;
let fishTailPick;
let fishTexture;
let fishes = [];

// 背景贴纸：先洗牌图片编号，抽到哪张才加载哪张。
const stickerNumbers = [1, 3, 4, 5, 7, 8, 9, 12, 13, 14, 15, 17, 18, 21, 22];
let unusedImages = [];
let backgroundStickers = [];
let stickerAudioContext;
let stickerBounceGain;
let stickerBounceSounds = [];

// ui 窗口
let sceneHost;
let sceneCanvas;
let sceneStatus;
let orbitStatus;
let choiceLoader;
let choiceLoaderFill;
const choiceLoadingDuration = 4000;
let stageRequest = 0;
const assetTasks = {};

//选择界面视窗
let itemWindow;
let pixelFont;

// 详情页的三张设备底图
let tvFrame;
let fridgeImage;
let heartbeatFrame;

let cursorModel;
let cursorPickModel;

//=============Item以及Item的子类=================//

//所有可选择的物品
class Item {
  // soundPath：这件物品的音频路径。还没有音频就不写，默认是 null
  constructor(name, files, soundPath = null) {
    this.name = name;     // 物品名字
    this.files = files;   // 要加载的 OBJ 路径（数组）
    this.models = [];     // 加载好的模型放这里，一开始是空的
    this.choicePickModels = [];
    this.soundPath = soundPath;
    this.sound = null;    // 加载好的声音
  }

  // 每件物品的 OBJ 已经居中，并统一成 200 单位的最大边长。
  async load(assetInfo) {
    let models = [];
    let clearModels = [];
    for (let part of assetInfo.parts) {
      if (part.opaque) {
        models.push(loadModel(part.file, { fileType: ".obj", normalize: false }));
      }
      let clearFile = assetInfo.translucent[part.file];
      if (clearFile) {
        clearModels.push(loadModel(clearFile, { fileType: ".obj", normalize: false }));
      }
    }

    // 贴图与各个部件并行加载，并保留部件的原有顺序。
    [this.artwork, this.models, this.clearModels] = await Promise.all([
      loadImageOnce(assetInfo.atlas),
      Promise.all(models),
      Promise.all(clearModels)
    ]);

    // 有音频路径才创建声音；createAudio 是 p5 自带的，不会在页面上显示播放器
    if (this.soundPath !== null) {
      this.sound = createAudio();
      this.sound.elt.addEventListener("error", () => {
        this.sound.remove();
        this.sound = null;
      }, { once: true });
      this.sound.elt.preload = "none";
      this.sound.elt.src = this.soundPath;
    }
  }

  // ----- 声音（没有音频时什么都不做） -----

  // 从头播放
  playSound() {
    if (this.sound !== null) {
      this.sound.stop();   // stop() 会回到开头
      this.sound.play();
    }
  }

  stopSound() {
    if (this.sound !== null) {
      this.sound.stop();
    }
  }

  // ----- 画自己 -----

  // 所有物品从同一个正面开始，再以自己的几何中心轻轻转动。
  float(bobDistance = 25) {
    rotateX(sin(frameCount * 0.003) * 0.25);
    rotateY(cos(frameCount * 0.0045) * 0.4);
    translate(0, sin(frameCount * 0.007) * bobDistance, 0);
  }

  // 画模型之前的准备：缩放到 size 大小，用贴图本来的颜色
  // 子类分部件画的时候（手机、磁带机）也用它
  useLook(size) {
    scale(size / 200);
    noStroke();
    noLights(); // 光泽和颜色已经画进纹理，避免网页灯光把配色压暗。
    texture(this.artwork);
  }

  // 透明的部件（比如磁带机的仓门）要在不透明部件之后画，让背后的零件可见
  drawClearParts() {
    let gl = drawingContext;
    let wroteDepth = gl.getParameter(gl.DEPTH_WRITEMASK);
    gl.depthMask(false);
    for (let part of this.clearModels) {
      model(part);
    }
    gl.depthMask(wroteDepth);
  }

  draw(size, bobDistance = 25) {
    push();
    this.float(bobDistance);
    this.useLook(size);
    for (let part of this.models) {
      model(part);
    }
    this.drawClearParts();
    pop();
  }

  // 给 colorPick 画的点击区域。颜色由调用的地方先 fill(tag(...))。
  // 和 draw() 调用同一个 float()，所以点击区域一定跟着物品漂浮。
  drawPick(size) {
    push();
    this.float();     // 和 draw() 一样的漂浮
    box(size);        // 用方块当点击区域
    pop();
  }

  drawChoicePick(size, bobDistance) {
    // 共用模型的顶点和面，生成给拾取层用的无贴图轮廓
    if (this.choicePickModels.length === 0) {
      for (let part of this.models.concat(this.clearModels)) {
        this.choicePickModels.push(makePickMesh(part));
      }
    }

    push();
    this.float(bobDistance);
    scale(size / 200);
    noLights();
    for (let silhouette of this.choicePickModels) {
      model(silhouette);
    }
    pop();
  }

  // ----- 交互：子类覆盖这四个方法 -----

  // 有详情素材的子类，在打开详情时单独加载。
  async loadDetail() {
  }

  // 每次进入交互界面时调用（从头开始）
  enter() {
  }

  // 离开交互界面时调用
  leave() {
    this.stopSound();
  }

  // 交互界面每一帧
  drawDetail() {
    this.draw(min(width, height) * 0.4);
  }

  // 在交互界面里点击。默认：什么都不做
  click() {
  }
}

// 逐字逐行出现的文字。笔记本、电脑、电视共用。
// 用法：
//   this.writer = new Typewriter(["第一行", "第二行"]);
//   enter() 里调用 this.writer.restart();
//   drawDetail() 里先设置 textFont / textSize / fill，再调用 this.writer.draw(x, y, 行距);
class Typewriter {
  constructor(lines = []) {
    this.lines = lines;     // 文案：字符串数组，每一项是一行
    this.speed = 0.5;       // 每帧出现几个字（0.5 = 每两帧一个字）
    this.startFrame = 0;    // 从哪一帧开始打字
  }

  // 从第一个字重新开始
  restart() {
    this.startFrame = frameCount;
  }

  // 现在应该显示出几个字
  shownCount() {
    return floor((frameCount - this.startFrame) * this.speed);
  }

  // 文案一共有几个字
  totalLength() {
    let total = 0;
    for (let i = 0; i < this.lines.length; i++) {
      total += this.lines[i].length;
    }
    return total;
  }

  // 跳过：让所有字马上出现
  finish() {
    this.startFrame = frameCount - ceil(this.totalLength() / this.speed);
  }

  // 从 (x, y) 开始，一行一行往下画
  draw(x, y, lineHeight) {
    let left = this.shownCount();   // 还剩几个字可以显示

    for (let i = 0; i < this.lines.length; i++) {
      if (left <= 0) {
        return;                     // 后面的行还没轮到
      }
      let line = this.lines[i];
      let part = line.substring(0, left);   // 这一行只取前 left 个字
      text(part, x, y + i * lineHeight);
      left = left - line.length;

      // 正在打的这一行：在最后一个字后面画一个闪烁的光标
      if (left < 0 && frameCount % 30 < 15) {
        text("_", x + textWidth(part), y + i * lineHeight);
      }
    }
  }
}

// 翻盖手机：点击开合。
// 盖子转 0 度 = 打开，转 closedAngle = 合上。
class Phone extends Item {
  constructor(name, files, soundPath) {
    super(name, files, soundPath);         // 先让 Item 存好 name / files / models
    this.open = false;          // 手机自己的状态：盖子开着吗？
    this.lidAngle = 0;          // 盖子现在转到多少度
    this.closedAngle = -2.4;    // 合上时盖子要转多少（弧度）。还穿模就再往 0 靠一点
    this.hingeY = 10;           // 转轴在模型里的位置（量出来的：底座和盖子的连接处）
    this.hingeZ = -27;
  }

  enter() {
    this.open = false;              // 每次进来都从合着开始
    this.lidAngle = this.closedAngle;
  }

  click() {
    this.open = !this.open;         // 点一下：开 ↔ 合
    if (this.open) {
      this.playSound();
    } else {
      this.stopSound();
    }
  }

  drawDetail() {
    // 1. 盖子的角度慢慢靠近目标（和相机跟随鼠标是同一个 lerp 技巧）
    let target = this.closedAngle;
    if (this.open) {
      target = 0;
    }
    this.lidAngle = lerp(this.lidAngle, target, 0.12);

    push();
    this.float();
    rotateX(-0.35);   // 稍微从上往下看，开合的动作更明显
    rotateY(0.6);
    this.useLook(min(width, height) * 0.5);

    // 2. 底座照常画
    model(this.models[0]);

    // 3. 盖子：移到转轴 → 转 → 移回来 → 画（和金鱼尾巴的三明治一样）
    translate(0, this.hingeY, this.hingeZ);
    rotateX(this.lidAngle);
    translate(0, -this.hingeY, -this.hingeZ);
    model(this.models[1]);
    pop();
  }
}

// 磁带机：点击开关仓门，同时播放 / 停止音乐。
// 一开始仓门打开、磁带在外面；点一下 → 磁带进去、仓门关上、开始播放；再点 → 停止、打开。
// models[0] 是磁带，models[1] 是机身，clearModels[0] 是半透明的仓门。
class CassettePlayer extends Item {
  constructor(name, files, soundPath) {
    super(name, files, soundPath);
    this.playing = false;
    this.openAmount = 1;    // 0 = 关好，1 = 完全打开
    // 仓门和磁带一起绕“靠近机身的那条长边”转（竖直的转轴，所以用 rotateY）。
    // 转轴位置是从模型里量出来的：仓门右边那条长边
    this.hingeX = 24.8;
    this.hingeZ = 48.6;
    // 导出的模型本来就是打开的样子：打开 = 转 0，关上 = 转 closedAngle
    this.openAngle = 0;
    this.closedAngle = -0.62; // 关上要转多少（弧度）。还穿模就再往 0 靠一点
  }

  enter() {
    this.playing = false;
    this.openAmount = 1;
  }

  click() {
    this.playing = !this.playing;
    if (this.playing) {
      this.playSound();
    } else {
      this.stopSound();
    }
  }

  drawDetail() {
    let target = 1;
    if (this.playing) {
      target = 0;           // 播放时仓门关上
    }
    this.openAmount = lerp(this.openAmount, target, 0.1);

    push();
    this.float();
    rotateX(-0.3);
    rotateY(0.2);          // 斜着看，仓门往外翻的动作才看得见
    this.useLook(min(width, height) * 0.5);

    // 机身
    model(this.models[1]);

    // 磁带 + 仓门：一起绕同一条转轴转（移到转轴 → 转 → 移回来）
    // lerp(关, 开, openAmount)：openAmount 是 0 就是关的角度，是 1 就是开的角度
    let doorAngle = lerp(this.closedAngle, this.openAngle, this.openAmount);
    translate(this.hingeX, 0, this.hingeZ);
    rotateY(doorAngle);
    translate(-this.hingeX, 0, -this.hingeZ);
    model(this.models[0]);   // 磁带
    this.drawClearParts();   // 仓门（半透明，所以最后画）
    pop();
  }
}

// 童年玩具：显示模型，点击播放一段录音。
// 点击时模型会“跳”一下，没有音频的时候也能看出点到了。
class ToyItem extends Item {
  constructor(name, files, soundPath) {
    super(name, files, soundPath);
    this.pop = 0;           // 1 = 刚点过，慢慢回到 0
  }

  click() {
    this.playSound();
    this.pop = 1;
  }

  drawDetail() {
    this.pop = lerp(this.pop, 0, 0.12);
    push();
    scale(1 + this.pop * 0.15);   // 点击时放大一点再缩回去
    this.draw(min(width, height) * 0.45);
    pop();
  }
}

// 笔 / 笔记本 / 书包：笔记本内页，文字一行一行出现。
// 点击：还没打完时，直接显示全部文字。
class NoteItem extends Item {
  constructor(name, files, lines) {
    super(name, files);
    this.writer = new Typewriter(lines);
  }

  enter() {
    this.writer.restart();
  }

  click() {
    this.writer.finish();
  }

  drawDetail() {
    let s = panelSize();
    let w = s * 0.72;            
    let h = s * 0.95;             
    let left = -w / 2;
    let top = -h / 2;
    let gap = s * 0.06;           

    begin2D();

    // 纸
    fill("#fbf6e4");
    rect(left, top, w, h);

    // 横线：从第 2 行开始画到底
    stroke("#9cc3e6");
    strokeWeight(1);
    for (let y = top + gap * 2; y < top + h; y += gap) {
      line(left, y, left + w, y);
    }

    // 左边的红色页边线
    stroke("#e88a8a");
    line(left + s * 0.1, top, left + s * 0.1, top + h);
    noStroke();

    // 装订孔：用和背景一样的蓝色画圆
    fill(0, 0, 255);
    for (let i = 0; i < 3; i++) {
      circle(left + s * 0.04, top + h * (0.2 + i * 0.3), s * 0.035);
    }

    // 文字：每一行正好写在一条横线上
    fill("#1d2a6b");
    textFont(pixelFont);
    textSize(gap * 0.9);
    textAlign(LEFT, BOTTOM);
    this.writer.draw(left + s * 0.13, top + gap * 3 - 2, gap);

    end2D();
  }
}

// CD：点击播放器图片切换播放 / 暂停。
class CDItem extends Item {
  constructor(name, files, soundPath) {
    super(name, files, soundPath);
    this.playing = false;
  }

  async loadDetail() {
    [this.pauseImage, this.playImage] = await Promise.all([
      loadImageOnce("2d-assets/musicPlayer-Pause.png"),
      loadImageOnce("2d-assets/musicPlayer-Play.png")
    ]);
  }

  leave() {
    if (this.playing && this.sound !== null) {
      this.sound.pause();
    }
    this.playing = false;
  }

  imageSize() {
    let ratio = this.pauseImage.width / this.pauseImage.height;
    let w = min(width * 0.5, height * 0.5 * ratio);
    return { w, h: w / ratio };
  }

  click() {
    let { w, h } = this.imageSize();
    if (abs(mouseX - width / 2) > w / 2 || abs(mouseY - height / 2) > h / 2) return;

    this.playing = !this.playing;
    if (this.sound !== null) {
      if (this.playing) {
        this.sound.play();
      } else {
        this.sound.pause();   // 暂停：下次从这里继续
      }
    }
  }

  drawDetail() {
    let img = this.playing ? this.playImage : this.pauseImage;
    let { w, h } = this.imageSize();

    begin2D();
    image(img, -w / 2, -h / 2, w, h);
    end2D();
  }
}

// 电脑：老式 Windows 界面（桌面 + 记事本窗口 + 任务栏），文字逐字出现
class ComputerItem extends Item {
  constructor(name, files, lines) {
    super(name, files);
    this.writer = new Typewriter(lines);
  }

  enter() {
    this.writer.restart();
  }

  click() {
    this.writer.finish();
  }

  drawDetail() {
    // 4:3 的屏幕
    let w = min(width * 0.85, height * 0.85 * 4 / 3);
    let h = w * 3 / 4;
    let left = -w / 2;
    let top = -h / 2;
    let u = w / 100;              // 1 个单位 = 屏幕宽的 1%，下面的尺寸都用它

    begin2D();
    textFont(pixelFont);

    // 桌面：Win98 的青绿色
    fill("#008080");
    rect(left, top, w, h);

    // 记事本窗口
    let winX = left + u * 8;
    let winY = top + u * 6;
    let winW = w - u * 16;
    let winH = h - u * 18;
    bevel(winX, winY, winW, winH);

    // 窗口标题栏
    fill("#000080");
    rect(winX + u * 0.6, winY + u * 0.6, winW - u * 1.2, u * 4.5);
    fill(255);
    textSize(u * 3.6);
    textAlign(LEFT, CENTER);
    text("memory.txt - Notepad", winX + u * 2, winY + u * 2.8);

    // 白色的文字区域
    fill(255);
    rect(winX + u * 1.2, winY + u * 6, winW - u * 2.4, winH - u * 7.2);

    // 文字
    fill(0);
    textSize(u * 3.8);
    textAlign(LEFT, TOP);
    this.writer.draw(winX + u * 3, winY + u * 8, u * 4.6);

    // 任务栏 + Start 按钮
    bevel(left, top + h - u * 6, w, u * 6);
    bevel(left + u, top + h - u * 5, u * 13, u * 4);
    fill(0);
    textSize(u * 3.4);
    textAlign(CENTER, CENTER);
    text("Start", left + u * 7.5, top + h - u * 3);

    end2D();
  }
}

// 电视：用透明电视框盖住屏幕边缘，文字逐字出现。
class TVItem extends Item {
  constructor(name, files, lines) {
    super(name, files);
    this.writer = new Typewriter(lines);
  }

  async loadDetail() {
    tvFrame = await loadImageOnce("2d-assets/TV.png");
  }

  enter() {
    this.writer.restart();
  }

  click() {
    this.writer.finish();
  }

  drawDetail() {
    let ratio = tvFrame.width / tvFrame.height;
    let w = min(width * 0.8, height * 0.8 * ratio);
    let h = w / ratio;
    let left = -w / 2;
    let top = -h / 2;

    // TV.png 里透明屏幕的位置，按图片宽高的比例计算。
    let sx = left + w * 0.208;
    let sy = top + h * 0.127;
    let sw = w * 0.584;
    let sh = h * 0.658;

    begin2D();
    textFont(pixelFont);

    fill("#0c1f14");
    rect(sx - 2, sy - 2, sw + 4, sh + 4);

    // 保留扫描线和闪烁，最后盖上电视外壳。
    fill(0, 0, 0, 70);
    for (let y = sy; y < sy + sh; y += 4) {
      rect(sx - 2, y, sw + 4, 1.5);
    }
    fill(120, 255, 170, random(5, 18));
    rect(sx - 2, sy - 2, sw + 4, sh + 4);

    fill("#5dffc9");
    textSize(sw * 0.06);
    textAlign(LEFT, TOP);
    this.writer.draw(sx + sw * 0.07, sy + sh * 0.08, sw * 0.075);

    image(tvFrame, left, top, w, h);
    end2D();
  }
}

// 冰箱：冰箱门上有一个冰箱贴（图片）和两张斜着的便签。
class FridgeItem extends Item {
  constructor(name, files, magnetPath, notes) {
    super(name, files);
    this.magnetPath = magnetPath;
    this.magnet = null;
    this.notes = notes;
  }

  async loadDetail() {
    let magnet = null;
    if (this.magnetPath !== null) {
      magnet = loadImageOnce(this.magnetPath).catch(() => null);
    }
    [fridgeImage, this.magnet] = await Promise.all([
      loadImageOnce("2d-assets/Fridge.png"),
      magnet
    ]);
  }

  drawDetail() {
    let h = panelSize();
    let w = h * fridgeImage.width / fridgeImage.height;
    let left = -w / 2;
    let top = -h / 2;

    begin2D();
    textFont(pixelFont);
    image(fridgeImage, left, top, w, h);

    // 冰箱贴放在上门右侧，避开图片里的把手和装饰。
    push();
    translate(left + w * 0.7, top + h * 0.24);
    rotate(-0.08);
    let m = w * 0.25;
    if (this.magnet !== null) {
      imageMode(CENTER);
      image(this.magnet, 0, 0, m, m * this.magnet.height / this.magnet.width);
    } else {
      fill("#101375");
      rect(-m / 2, -m / 2, m, m, w * 0.025);
      fill(255);
      textSize(w * 0.06);
      textAlign(CENTER, CENTER);
      text("MAGNET", 0, 0);
    }
    pop();

    // 两张便签：不同颜色、不同角度
    this.drawNote(this.notes[0], left + w * 0.32, top + h * 0.63, -0.12, "#6affd2", w);
    this.drawNote(this.notes[1], left + w * 0.67, top + h * 0.77, 0.09, "#ff3ea8", w);

    end2D();
  }

  // 画一张便签：中心在 (x, y)，转 angle 弧度
  drawNote(words, x, y, angle, paperColor, w) {
    let n = w * 0.37;    // 便签边长
    push();
    translate(x, y);
    rotate(angle);

    // 影子
    fill(0, 0, 0, 40);
    rect(-n / 2 + n * 0.03, -n / 2 + n * 0.04, n, n);
    // 纸
    fill(paperColor);
    rect(-n / 2, -n / 2, n, n);
    // 顶上的胶带
    fill(255, 255, 255, 150);
    rect(-n * 0.18, -n * 0.55, n * 0.36, n * 0.12);

    // 文字：text 给了宽和高，就会在框里自动换行
    fill("#333333");
    textSize(n * 0.15);
    textAlign(LEFT, TOP);
    text(words, -n / 2 + n * 0.1, -n / 2 + n * 0.12, n * 0.8, n * 0.8);
    pop();
  }
}

//医疗设备/心电图
class MedicalItem extends Item {
  constructor(name, files, soundPath) {
    super(name, files, soundPath);
    this.playing = false;
    this.phase = 0;
  }

  async loadDetail() {
    heartbeatFrame = await loadImageOnce("2d-assets/HeartBeat.png");
  }

  enter() {
    this.playing = false;
    this.phase = 0;
    this.stopSound();
  }

  click() {
    this.playing = !this.playing;

    if (this.sound === null) return;

    if (this.playing) {
      this.sound.play();
    } else {
      this.sound.pause();
    }
  }

  heartbeat(t) {
    // 用平滑的峰叠出 P 波、QRS 波群和 T 波。
    const peak = (center, spread) => {
      const d = (t - center) / spread;
      return Math.exp(-d * d);
    };

    return 0.12 * peak(0.18, 0.045)
      - 0.16 * peak(0.31, 0.018)
      + peak(0.35, 0.020)
      - 0.24 * peak(0.39, 0.024)
      + 0.23 * peak(0.57, 0.080);
  }

  drawDetail() {
    if (this.playing) {
      this.phase = (this.phase + deltaTime * 0.0012) % 1;
    }

    const ratio = heartbeatFrame.width / heartbeatFrame.height;
    const w = min(width * 0.72, height * 0.75 * ratio, 480);
    const h = w / ratio;
    const left = -w / 2;
    const top = -h / 2;

    // HeartBeat.png 的透明开口，波形和播放状态都画在屏幕里面。
    const sx = left + w * 0.124;
    const sy = top + h * 0.133;
    const sw = w * 0.731;
    const sh = h * 0.668;
    const baseY = sy + sh * 0.62;
    const inset = sw * 0.045;
    const traceW = sw - inset * 2;

    begin2D();

    fill("#101E20");
    rect(sx - 2, sy - 2, sw + 4, sh + 4);

    stroke("#294443");
    strokeWeight(1);
    line(sx + inset, baseY, sx + sw - inset, baseY);

    noFill();
    stroke(this.playing ? "#94E8CA" : "#669D8F");
    strokeWeight(1.6);
    beginShape();
    for (let x = 0; x <= traceW; x++) {
      const t = (this.phase + x / traceW * 2.2) % 1;
      vertex(sx + inset + x, baseY - this.heartbeat(t) * sh * 0.43);
    }
    endShape();

    // 图标提示下一次点击会执行什么。
    const cx = sx + sw * 0.92;
    const cy = sy + sh * 0.88;
    const r = sw * 0.018;
    noStroke();
    fill("#A6C5BE");
    if (this.playing) {
      rect(cx - r, cy - r, r * 0.65, r * 2, 1);
      rect(cx + r * 0.35, cy - r, r * 0.65, r * 2, 1);
    } else {
      triangle(cx - r, cy - r, cx - r, cy + r, cx + r, cy);
    }

    image(heartbeatFrame, left, top, w, h);
    end2D();
  }
}
//=============Item以及Item的子类=================//

// 背景里的一只金鱼。每选中一件物品，就 new 一只。
class Fish {
  constructor() {
    this.size = random(150, 880);                      // 大小
    this.normalSpeed = random(0.8, 2.8);              // 平常每帧游多远
    this.speed = this.normalSpeed;
    this.y = random(-height* 0.9, height * 0.85);   // 高度
    this.z = random(-1000, -500);                     // 在时钟后面
    this.phase = random(TWO_PI);                      // 尾巴摆动的起点，让每只鱼错开

    // 鱼游出画面的边界：离相机越远，能看到的范围越宽（相似三角形），再加半条鱼长
    let camDist = (height / 2) / tan(PI / 6);         // fishCam 离原点的距离
    this.edge = width / 2 * (camDist - this.z) / camDist + this.size / 2;

    this.x = -this.edge;                              // 从画面左边外面出发（要在 edge 算好之后）
  }

  // 点到这条鱼时，给它一次向前的冲刺。
  boost() {
    this.speed = this.normalSpeed + 10;
  }

  // 每帧往右游一点，并让速度逐渐回到平常。
  move() {
    this.x += this.speed;
    this.phase += 0.1 * (this.speed - this.size / 400);
    this.speed = lerp(this.speed, this.normalSpeed, 0.05);
    if (this.speed - this.normalSpeed < 0.05) {
      this.speed = this.normalSpeed;
    }
    if (this.x > this.edge) {
      this.x = -this.edge;
    }
  }

  draw(picking = false) {
    push();
    translate(this.x, this.y, this.z);

    // 模型本来朝左，转 180° 让它朝右游。
    rotateY(PI);
    scale(this.size / 200);
    noLights();

    let body = fishBody;
    let tail = fishTail;
    if (picking) {
      body = fishBodyPick;
      tail = fishTailPick;
    } else {
      texture(fishTexture);
    }
    model(body);

    push();
    translate(47, 0, 0);     // 把原点移到尾巴和身体的连接处
    rotateY(sin(this.phase) * 0.5);
    translate(-47, 0, 0);    // 移回来，模型就会绕连接处转
    model(tail);
    pop();

    pop();
  }
}

// 预加载反弹音效，让多张贴纸的音效可以同时播放。
async function loadStickerBounceSounds() {
  stickerAudioContext = new AudioContext();
  stickerBounceGain = stickerAudioContext.createGain();
  stickerBounceGain.gain.value = 0.35;
  stickerBounceGain.connect(stickerAudioContext.destination);

  const files = [
    "sound/chimes.wav",
    "sound/ding.wav",
    "sound/notify.wav",
    "sound/Windows XP Critical Stop.wav",
    "sound/Windows XP Ding.wav",
    "sound/Windows XP Error.wav",
    "sound/Windows XP Hardware Insert.wav",
    "sound/Windows XP Pop-up Blocked.wav",
    "sound/Windows XP Start.wav",
  ];
  const results = await Promise.allSettled(files.map(async (file) => {
    const response = await fetch(file);
    if (!response.ok) throw new Error(`无法加载音效：${file}`);
    return stickerAudioContext.decodeAudioData(await response.arrayBuffer());
  }));
  stickerBounceSounds = results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : []
  );
}

function playStickerBounceSound() {
  if (stickerBounceSounds.length === 0) return;

  const source = stickerAudioContext.createBufferSource();
  source.buffer = random(stickerBounceSounds);
  source.connect(stickerBounceGain);
  source.start();
}

// 背景里的2d图片
class BackgroundSticker {
  constructor(img) {
    this.img = img;
    // -1 和 1 对应图片刚好碰到可移动区域的两端
    this.x = random(-1, 1);
    this.y = random(-1, 1);
    this.size = random(0.02, 0.45);

    let angle = random(TWO_PI);
    let speed = random(20, 140);
    this.vx = cos(angle) * speed;
    this.vy = sin(angle) * speed;
  }

  move(xLimit, yLimit) {
    let seconds = min(deltaTime, 50) / 1000;
    this.x += this.vx * seconds / xLimit;
    this.y += this.vy * seconds / yLimit;

    const hitSide = this.x < -1 || this.x > 1;
    const hitTopOrBottom = this.y < -1 || this.y > 1;

    if (hitSide) {
      this.x = constrain(this.x, -1, 1);
      this.vx *= -1;
    }
    if (hitTopOrBottom) {
      this.y = constrain(this.y, -1, 1);
      this.vy *= -1;
    }

    if (hitSide || hitTopOrBottom) playStickerBounceSound();
  }

  draw() {
    let longSide = min(width, height) * this.size;
    let ratio = longSide / max(this.img.width, this.img.height);
    let imageWidth = this.img.width * ratio;
    let imageHeight = this.img.height * ratio;
    let xLimit = (width - imageWidth) / 2;
    let yLimit = (height - imageHeight) / 2;

    this.move(xLimit, yLimit);
    image(this.img, this.x * xLimit, this.y * yLimit, imageWidth, imageHeight);
  }
}

// ===== 数据 =====

// 五个阶段，每个阶段三件物品
const stages = [
  {
    title: "Childhood",
    items: [
      new ToyItem("Yo-yo", ["3d-assets/yoyo/yoyo.obj"], "sound/toy1.mp3"),
      new ToyItem("Toy car", ["3d-assets/car/car.obj"], "sound/toy2.mp3"),
      new ToyItem("Digital pet", ["3d-assets/pet/pet.obj"], "sound/toy3.mp3")
    ]
  },
  {
    title: "School",
    items: [
      new NoteItem("Notebook", ["3d-assets/blue-herbarium/blue-herbarium.obj"],
        [
          "In the future, we might",
          "not need textbooks anymore.",
          "",
          "Every student will have",
          "their own computer. ",
          "",
          "Maybe school will become",
          "a place where we can",
          "learn anything we want."
        ]),
      new NoteItem("Pen", ["3d-assets/ripple-pen/ripple-pen.obj"],
        [
          "I want to become",
          "an inventor.",
          "",
          "I want to build robots",
          "and machines that can take",
          "us to places we have",
          "never been before."]
      ),
      new NoteItem("Backpack", ["3d-assets/backpack/backpack.obj"],
        [
          "To Future Me,",
          "By the time you read this,",
          "you will probably have a",
          "completely different life.",
          "",
          "Are you doing what you",
          "always wanted to do?",
          "",
          "Do you remember the",
          "games we used to play?"
        ])
    ]
  },
  {
    title: "Portable electronics",
    items: [
      new Phone("Flip phone", ["3d-assets/phone-lid/phone-base.obj", "3d-assets/phone-lid/phone-lid.obj"], "sound/electronic1.mp3"),
      new CassettePlayer(
        "Cassette player",
        [
          "3d-assets/tideline-cassette-player/cassette.obj",
          "3d-assets/tideline-cassette-player/cassette-door.obj",
          "3d-assets/tideline-cassette-player/cassette-player.obj"
        ],
        "sound/electronic2.mp3"
      ),
      new CDItem("CD", ["3d-assets/cd/cd.obj"], "sound/electronic3.mp3")
    ]
  },
  {
    title: "Home electronics",
    items: [
      new ComputerItem("Computer", ["3d-assets/view-crt/view-crt.obj"], [
        "WELCOME TO MY HOMEPAGE!!!",
        "Last updated: 08/16/2003",
        "About Me:",
        "I love computers, video games, music and space!",
        "My Dream:",
        "To travel around the world and make something really",
        "cool with computers.",
        "Thanks for visiting!",
        "Don't forget to sign my guestbook! :D",
        "~ UNDER CONSTRUCTION ~"
      ]),
      new TVItem("TV", ["3d-assets/tv/tv.obj"], [
        "We are entering an age without boundaries.",
        "Information travels",
        "faster than ever before. ",
        "Distance is becoming a",
         "thing of the past.",
        "Perhaps, through technology,",
        "",
        "A connected world. A shared future."
      ]),
      new FridgeItem("Fridge", ["3d-assets/fridge/fridge.obj"], "2d-assets/素材 (22).png", [
        "new millennium",
        "wonderful world"
      ])
    ]
  },
  {
    title: "Medical equipment",
    items: [
      new MedicalItem("IV bag", ["3d-assets/aqua-care-iv/aqua-care-iv.obj"], "sound/medical1.wav"),
      new MedicalItem("Stethoscope", ["3d-assets/stethoscope/stethoscope.obj"], "sound/medical2.wav"),
      new MedicalItem("Thermometer", ["3d-assets/thermometer/thermometer.obj"], "sound/medical3.wav")
    ]
  }
];


// ===== 按需加载资源 =====

// 同一个资源共用一个加载任务，加载失败后允许重试。
function loadOnce(key, load) {
  if (!assetTasks[key]) {
    assetTasks[key] = load().catch(error => {
      delete assetTasks[key];
      throw error;
    });
  }
  return assetTasks[key];
}

function loadImageOnce(path) {
  return loadOnce(path, () => loadImage(path));
}

function loadClockFrame(index) {
  return loadOnce("clock:" + index, async () => {
    let name = "clock-0" + (index + 1);
    let path = "3d-assets/" + name + "/" + name + ".obj";
    clocks[index] = await loadModel(path, { fileType: ".obj", normalize: false });
    clockPickModels[index] = makePickMesh(clocks[index]);
  });
}

function loadChoiceStage(stageIndex) {
  return loadOnce("stage:" + stageIndex, async () => {
    let models = loadOnce("materials", () => loadJSON("3d-assets/prop-materials.json"))
      .then(materials => {
        let tasks = [];
        for (let item of stages[stageIndex].items) {
          let file = item.files[0];
          tasks.push(loadOnce("item:" + file, () => item.load(materials[file])));
        }
        return Promise.all(tasks);
      });
    [itemWindow] = await Promise.all([
      loadImageOnce("2d-assets/ItemBack.png"),
      models
    ]);
  });
}

async function loadChoiceWithAnimation(stageIndex, request) {
  view = "loading";
  hovered = 0;
  cursor(ARROW);
  choiceLoader.hidden = false;

  // 重复的格数会停一拍，整个动画每次都按相同的节奏走。
  let blocks = [0, 2, 3, 3, 6, 7, 7, 10, 11, 12, 12];
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    blocks = [8, 8];
  }
  let frames = [];
  for (let count of blocks) {
    frames.push({ transform: "scaleX(" + count / 12 + ")", easing: "step-end" });
  }
  let animation = choiceLoaderFill.animate(frames, {
    duration: choiceLoadingDuration,
    fill: "forwards"
  });

  // 让浏览器先显示加载条，再开始读模型。
  let firstPaint = new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
  let models = firstPaint.then(() => {
    if (request === stageRequest) return loadChoiceStage(stageIndex);
  });
  await Promise.all([animation.finished, models]);
}

function hideChoiceLoader() {
  if (choiceLoader.hidden) return;
  choiceLoader.hidden = true;
  for (let animation of choiceLoaderFill.getAnimations()) {
    animation.cancel();
  }
}

function loadFish() {
  return loadOnce("fish", async () => {
    [fishBody, fishTail, fishTexture] = await Promise.all([
      loadModel("3d-assets/goldfish/goldfish-body.obj", { fileType: ".obj", normalize: false }),
      loadModel("3d-assets/goldfish/goldfish-tail.obj", { fileType: ".obj", normalize: false }),
      loadImageOnce("3d-assets/goldfish/albedo.jpg")
    ]);
    fishBodyPick = makePickMesh(fishBody);
    fishTailPick = makePickMesh(fishTail);
  });
}

function addSelectionEffects() {
  loadClockFrame(countChosen()).catch(error => console.error("无法加载下一帧时钟", error));
  let currentFishes = fishes;
  loadFish().then(() => {
    if (fishes === currentFishes) fishes.push(new Fish());
  }).catch(error => console.error("无法加载金鱼", error));

  let currentStickers = backgroundStickers;
  for (let i = 0; i < 2 && unusedImages.length > 0; i++) {
    let number = unusedImages.pop();
    loadImageOnce("2d-assets/素材 (" + number + ").png").then(img => {
      if (backgroundStickers === currentStickers) {
        backgroundStickers.push(new BackgroundSticker(img));
      }
    }).catch(error => console.error("无法加载贴纸", error));
  }
  // 有贴纸时才开始加载反弹音效。
  if (!stickerAudioContext) {
    loadStickerBounceSounds().catch(error => console.error("无法加载贴纸音效", error));
  }
  if (stickerAudioContext && stickerAudioContext.state === "suspended") {
    stickerAudioContext.resume().catch(() => {});
  }
}

// ===== p5 入口 =====

async function setup() {
  // ui 窗口
  sceneHost = document.getElementById("scene");
  sceneCanvas = createCanvas(sceneHost.clientWidth, sceneHost.clientHeight, WEBGL);
  sceneCanvas.parent(sceneHost);

  fishCam = createCamera();   // 金鱼专用，永远不动
  orbitCam = createCamera();
  choiceCam = createCamera();
  setCamera(orbitCam);

  sceneStatus = document.querySelector("#statusbar .status-wide");
  choiceLoader = document.getElementById("choice-loader");
  choiceLoaderFill = choiceLoader.querySelector(".choice-loader-fill");
  orbitStatus = sceneStatus.textContent;
  sceneStatus.textContent = "Opening After Before…";

  // 第一屏只需要初始时钟和轨道上的光标模型。
  const firstAssets = await Promise.all([
    loadModel("3d-assets/cursor/cursor.obj", { fileType: ".obj", normalize: true }),
    loadClockFrame(0)
  ]).catch(error => {
    console.error("无法加载开场资源", error);
    sceneStatus.textContent = "Could not load the opening scene. Reload to retry.";
    return null;
  });
  if (firstAssets === null) return;

  cursorModel = firstAssets[0];
  cursorPickModel = makePickMesh(cursorModel);
  unusedImages = shuffle(stickerNumbers);
  sceneStatus.textContent = orbitStatus;

  select("#titlebar-close").mouseClicked(backToOrbit);
  select("#menu-reset").mouseClicked(resetAll);
  sceneCanvas.mouseClicked(sceneClicked);
}

function draw() {
  background("blue");
  if (!cursorModel || !clocks[0]) return;

  if (view === "orbit") {
    moveOrbitCamera();
    for (let fish of fishes) {
      fish.move();
    }
    updateHover(drawPickLayer);
    setLights();

    // 金鱼用固定的相机画，不受鼠标视角和滚轮影响
    setCamera(fishCam);
    drawBackgroundStickers();
    for (let fish of fishes) {
      fish.draw();
    }

    clearDepth(); // 不用金鱼相机的深度去遮挡前景。
    setCamera(orbitCam); // 切回轨道相机，画时钟和轨道
    drawClock(); //调用drawClock函数在画布中心画clock
    drawOrbit(false); //调用drawOrbit函数在画布中心画轨道和光球
  } else if(view === "choose"){
    if (choiceLoader.hidden) updateHover(drawChoicePickLayer);
    setLights();
    drawChoices(false);
    // 第一帧模型画好以后，再撤掉加载画面。
    hideChoiceLoader();
  }else if(view === "detail"){
    setLights()
    chosen[activeStage].drawDetail()
  }
}

// 控制 orbit 界面视角跟随鼠标晃动
function moveOrbitCamera() {
  let targetX = map(mouseX, 0, width, 220, -180, true);
  let targetY = map(mouseY, 0, height, 120, -270, true);

  lookX = lerp(lookX, targetX, 0.05);
  lookY = lerp(lookY, targetY, 0.05);

  let distance = (height / 2) / tan(PI / 6) * zoom;
  orbitCam.camera(lookX, lookY, distance, 0, 0, 0, 0, 1, 0);
}

// p5 在滚动滚轮时自动调用
function mouseWheel(event) {
  if (view === "orbit") {
    zoom += event.delta * 0.0005;
    zoom = constrain(zoom, 1, 1.65);
  }
  return false; // 阻止页面滚动
}

//设定灯光
function setLights() {
  ambientLight(60);
  pointLight(color("#24d2ac"),-200,600,500)
  directionalLight(color("#c07593"), -0.35, 0.3, -1);
  directionalLight(color("#00a2ff"),1, 0.2, -0.4);
  noStroke();
}

function windowResized() {
  resizeCanvas(sceneHost.clientWidth, sceneHost.clientHeight, true);

  // 更新背景相机的视野，让贴纸仍然在画布边缘反弹
  let fishFov = 2 * atan(height / (2 * fishCam.eyeZ));
  fishCam.perspective(fishFov, width / height);

  if (view !== "orbit") {
    choiceCam.ortho();
  }
}

// 检测点击选取
function sceneClicked() {
  if (stickerAudioContext && stickerAudioContext.state === "suspended") {
    stickerAudioContext.resume().catch(() => {});
  }

  if (view === "orbit") {
    updateHover(drawPickLayer);
    if (hovered > stages.length) {
      let fishIndex = hovered - stages.length - 1;
      fishes[fishIndex].boost();
    } else if (hovered > 0) {
      openStage(hovered - 1); // 球的编号从 1 开始，阶段下标从 0 开始
    }
  } else if (view === "choose") {
    updateHover(drawChoicePickLayer);
    if (hovered === 0) return;

    // 物品编号从 1 开始，items 下标从 0 开始，所以 hovered - 1
    chosen[activeStage] = stages[activeStage].items[hovered - 1];
    backToOrbit();
    addSelectionEffects(); // 每选一件，加一条鱼和两张贴纸。
  }else if(view === "detail"){
    chosen[activeStage].click()
  }
}


// ===== 切换画面 =====

// 选择页等动画和资源都就绪。返回或重置时取消切换。
async function openStage(stageIndex) {
  let request = ++stageRequest;
  let item = chosen[stageIndex];
  let name = item === null ? stages[stageIndex].title : item.name;
  sceneStatus.textContent = "Loading " + name + "…";

  let load;
  if (item === null) {
    load = loadChoiceWithAnimation(stageIndex, request);
  } else {
    load = Promise.all([
      loadOnce("detail:" + item.files[0], () => item.loadDetail()),
      loadOnce("font", async () => {
        pixelFont = await loadFont("fonts/VT323-Regular.ttf");
      })
    ]);
  }

  let ready = await load.then(() => true).catch(error => {
    if (request === stageRequest) {
      console.error("无法加载 " + name, error);
      if (item === null) backToOrbit();
      sceneStatus.textContent = "Could not load " + name + ". Click again to retry.";
    }
    return false;
  });
  if (!ready || request !== stageRequest) return;

  if (item === null) {
    view = "choose";
  } else {
    view = "detail";
    item.enter();
  }
  sceneStatus.textContent = orbitStatus;
  activeStage = stageIndex;
  hovered = 0;
  cursor(ARROW);

  setCamera(choiceCam);
  // 平行投影：远近一样大，三件物品看起来整齐。
  // 设在相机上，而不是在 drawChoices 里每帧调用 ortho()，因为 colorPick 里调用 ortho() 会算错。
  choiceCam.ortho();
}

function backToOrbit() {
  stageRequest++;
  hideChoiceLoader();
  sceneStatus.textContent = orbitStatus;
  if (view === "detail") chosen[activeStage].leave();
  view = "orbit";
  setCamera(orbitCam);
  hovered = 0; // 清掉三选一画面留下的编号，避免下一次点击误开阶段
}


// ===== 重置所有 =====
function resetAll() {
  backToOrbit();
  chosen = [null, null, null, null, null]; 
  fishes = [];
  backgroundStickers = [];
  unusedImages = shuffle(stickerNumbers);
}

// ===== 鼠标悬停（GPU 拾取）=====

// colorPick 会在看不见的地方把 layer 画一遍：
// 每个可点的东西涂成自己编号的颜色，再读出鼠标下面那个点的颜色，就知道点的是谁。
// layer 是一个函数：轨道画面传 drawPickLayer，三选一画面传 drawChoicePickLayer。
function updateHover(layer) {
  hovered = colorPick(mouseX, mouseY, layer);

  if (view === "orbit") {
    if (hovered > stages.length) {
      // 点到时钟。它会挡住后面的鱼，但自己不响应。
      hovered = 0;
    } else if (hovered === 0 && fishes.length > 0) {
      // colorPick 用当前相机。前景没命中时，再用金鱼相机拾取。
      setCamera(fishCam);
      let fishId = colorPick(mouseX, mouseY, drawFishPickLayer);
      setCamera(orbitCam);
      if (fishId > 0) {
        hovered = stages.length + fishId;
      }
    }
  }

  if (hovered > 0) {
    cursor(HAND);
  } else {
    cursor(ARROW);
  }
}

function drawChoicePickLayer() {
  drawChoices(true);
}

function drawPickLayer() {
  // 给时钟一个单独的编号，能把挡住的鱼和前景空白区分开。
  fill(tag(stages.length + 1));
  drawClock(true);
  drawOrbit(true);
}

function drawFishPickLayer() {
  for (let i = 0; i < fishes.length; i++) {
    fill(tag(i + 1));
    fishes[i].draw(true);
  }
}

// 拾取层共用原模型的形状，用纯编号颜色代替材质和贴图。
function makePickMesh(mesh) {
  let silhouette = new p5.Geometry();
  silhouette.vertices = mesh.vertices;
  silhouette.faces = mesh.faces;
  return silhouette;
}


// ===== 时钟 =====

// 数已经选了几件(决定时钟状态和背景的鱼)
function countChosen() {
  let count = 0;
  for (let i = 0; i < chosen.length; i++) {
    if (chosen[i] !== null) {
      count++;
    }
  }
  return count;
}

// 时钟画多大。轨道也要用它来找到指针转轴的位置。
function clockSize() {
  return min(width, height) * 0.45;
}

function drawClock(picking = false) {
  let index = countChosen();
  // 新状态还在加载时，先显示已加载的最近一帧。
  while (index > 0 && !clocks[index]) index--;
  push();
  scale(clockSize());
  if (picking) {
    model(clockPickModels[index]);
  } else {
    model(clocks[index]);
  }
  pop();
}


// ===== 轨道和光球 =====

// picking 为 true 时是给 colorPick 画的：只画编号球，不画圆环
function drawOrbit(picking) {
  let radius = min(width, height) * 0.55; 

  push();
  // 把原点移到时钟指针的转轴上，轨道就绕着指针转
  translate(0, -0.251411 * clockSize(), 0.030923 * clockSize());

  // 主轨道：一个圆环 + 五颗光球，用同一组旋转
  push();
  scale(1.55);
  rotateX(-PI / 2);
  rotateZ(-PI / 6 + frameCount * 0.003);
  rotateY(0.2 + sin(frameCount * 0.002) * 0.15);
  if (picking === false) {
    drawRing(radius, 100, 0.5);
  }
  for (let i = 0; i < 5; i++) {
    drawBall(i, radius, picking);
  }
  pop();

  // 两条装饰轨道，只有圆环
  if (picking === false) {
    push();
    rotateX(-PI / 2 - 0.01);
    rotateZ(PI / 6 + sin(frameCount * 0.003) * 0.4);
    rotateY(0.3 - sin(frameCount * 0.002) * 0.2);
    drawRing(radius, 110, 1);
    pop();

    push();
    rotateX(PI / 2 + 0.01);
    rotateZ(PI / 12 + sin(frameCount * 0.003) * 0.5);
    rotateY(0.4 + sin(frameCount * 0.002) * 0.01);
    drawRing(radius, 150, 4);
    pop();
  }

  pop();
}

// 画一个圆环。opacity 是透明度，weight 是线的粗细。
function drawRing(radius, opacity, weight) {
  push();
  noFill();
  stroke(120, 215, 255, opacity);
  strokeWeight(weight);
  ellipse(0, 0, radius * 2, radius * 2, 48);
  pop();
}

// 第 i 颗光球。拾取时：涂编号颜色；还没选：画发光球；选过了：画选中的物品。
function drawBall(i, radius, picking) {
  let angle = -HALF_PI + TWO_PI * (i + 0.4) / 5;

  push();
  translate(cos(angle) * radius, sin(angle) * radius, 0);

  if (chosen[i] !== null) {
    rotateZ(angle);
    rotateX(HALF_PI);
    rotateY(HALF_PI);

    rotateY(frameCount * 0.008);
    rotateZ(sin(frameCount * 0.001) * 0.8);
    translate(0, sin(frameCount * 0.0065) * 80, 0);
  } else {
    rotateX(-HALF_PI);
    scale(0.8);
  }

  if (picking) {
    noLights();
    noStroke();
    fill(tag(i + 1));

    if (chosen[i] === null) {
      model(cursorPickModel);
    } else {
      chosen[i].drawPick(60);
    }

  } else if (chosen[i] === null) {

    if (hovered === i + 1) {
      emissiveMaterial(80, 255, 0);
    } else {
      emissiveMaterial(120, 225, 255);
    }

    model(cursorModel);

  } else {
    chosen[i].draw(190);
  }

  pop();
}

// ===== 三选一画面 =====

// 拾取层只画物品轮廓，可见画面再画窗口框
function drawChoices(picking) {
  let items = stages[activeStage].items;
  let frameWidth = min(width * 0.22, height * 0.62);
  let frameHeight = frameWidth * itemWindow.height / itemWindow.width;
  let itemSize = min(frameWidth * 0.9, frameHeight * 0.6);

  for (let i = 0; i < items.length; i++) {
    let centerX = (i - 1) * width * 0.24;
    if (picking) {
      // 鼠标在边框或按钮上时，跳过这个窗口
      let localX = mouseX - width / 2 - centerX;
      let localY = mouseY - height / 2;
      if (localX < -frameWidth * 0.44 || localX > frameWidth * 0.47 ||
          localY < -frameHeight * 0.42 || localY > frameHeight * 0.26) {
        continue;
      }
    }

    push();
    translate(centerX, 0, 0);
    noStroke();

    // 拾取轮廓和可见物品使用同样的位置、大小和漂浮距离
    push();
    translate(frameWidth * 0.015, -frameHeight * 0.08, 0);
    let size = hovered === i + 1 ? itemSize * 1.15 : itemSize;
    let bobDistance = frameHeight * 0.07;
    if (picking) {
      fill(tag(i + 1));
      items[i].drawChoicePick(size, bobDistance);
    } else {
      items[i].draw(size, bobDistance);
    }
    pop();

    if (!picking) {
      // 平行投影下，前移窗口边框不会改变它的尺寸
      translate(0, 0, frameHeight);
      noLights();
      noTint();
      imageMode(CENTER);
      image(itemWindow, 0, 0, frameWidth, frameHeight);
    }

    pop();
  }
}

//背景图片
function drawBackgroundStickers() {
  if (backgroundStickers.length === 0) return;

  push();
  noLights();
  imageMode(CENTER);
  tint(255, 80);

  for (let sticker of backgroundStickers) {
    sticker.draw();
  }

  pop();
  clearDepth();
}


//======================各object自己的interaction部分=====================//
// 开始画 2D 平面：关掉灯光和深度测试。
// 关掉深度测试以后，后画的会盖住先画的，和普通的 2D 画布一样。
function begin2D() {
  push();
  noLights();
  noStroke();
  imageMode(CORNER);
  rectMode(CORNER);
  drawingContext.disable(drawingContext.DEPTH_TEST);
}

// 画完 2D 平面：把深度测试打开，恢复原来的设置
function end2D() {
  drawingContext.enable(drawingContext.DEPTH_TEST);
  pop();
}

// 2D 面板的基准大小：按画布短边算，窗口变大变小时都合适
function panelSize() {
  return min(width, height) * 0.85;
}

// Win98 风格的凸起灰色方块（和网页上的按钮同一个原理：左上亮、右下暗）
function bevel(x, y, w, h) {
  noStroke();
  fill("#c0c0c0");
  rect(x, y, w, h);
  strokeWeight(2);
  stroke(255);
  line(x, y, x + w, y);          // 上边：亮
  line(x, y, x, y + h);          // 左边：亮
  stroke("#404040");
  line(x, y + h, x + w, y + h);  // 下边：暗
  line(x + w, y, x + w, y + h);  // 右边：暗
  noStroke();
}