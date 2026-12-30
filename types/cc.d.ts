declare module 'cc' {
  export interface IPropertyOptions {
    type?: unknown;
    tooltip?: string;
    visible?: boolean | (() => boolean);
    displayName?: string;
    serializable?: boolean;
  }

  export namespace _decorator {
    export function ccclass(name?: string): ClassDecorator;
    export function property(options?: IPropertyOptions | unknown): PropertyDecorator;
  }

  export class Vec2 {
    x: number;
    y: number;
    constructor(x?: number, y?: number);
    set(x: number, y: number): Vec2;
    clone(): Vec2;
  }

  export class Vec3 {
    x: number;
    y: number;
    z: number;
    constructor(x?: number, y?: number, z?: number);
    set(x: number, y: number, z?: number): Vec3;
    set(other: Vec3): Vec3;
    clone(): Vec3;
    static lerp(out: Vec3, a: Vec3, b: Vec3, t: number): Vec3;
  }

  export class Color {
    r: number;
    g: number;
    b: number;
    a: number;
    constructor(r?: number, g?: number, b?: number, a?: number);
    static readonly WHITE: Color;
    static readonly BLACK: Color;
  }

  export class Size {
    width: number;
    height: number;
    constructor(width?: number, height?: number);
  }

  export class Rect {
    x: number;
    y: number;
    width: number;
    height: number;
    constructor(x?: number, y?: number, width?: number, height?: number);
  }

  export class Asset {
    name: string;
  }

  export class JsonAsset extends Asset {
    json: Record<string, any> | null;
  }

  export class ImageAsset extends Asset {
    readonly width: number;
    readonly height: number;
  }

  export class Texture2D extends Asset {
    readonly width: number;
    readonly height: number;
    image: ImageAsset | null;
  }

  export class SpriteFrame extends Asset {
    texture: Texture2D | null;
    rect: Rect;
    originalSize: Size;
    offset: Vec2;
    rotated: boolean;
    reset(info?: {
      texture?: Texture2D;
      rect?: Rect;
      originalSize?: Size;
      offset?: Vec2;
      isRotate?: boolean;
    }): void;
  }

  export class Prefab extends Asset {}
  export class Font extends Asset {}
  export class AudioClip extends Asset {}

  export class EventTouch {
    getUILocation(out?: Vec2): Vec2;
    getLocation(out?: Vec2): Vec2;
  }

  export class Node {
    static EventType: {
      TOUCH_START: string;
      TOUCH_MOVE: string;
      TOUCH_END: string;
      TOUCH_CANCEL: string;
    };

    name: string;
    active: boolean;
    parent: Node | null;
    children: Node[];
    position: Vec3;
    worldPosition: Vec3;
    scale: Vec3;
    eulerAngles: Vec3;
    readonly isValid: boolean;

    constructor(name?: string);
    addChild(child: Node): void;
    insertChild(child: Node, siblingIndex: number): void;
    removeChild(child: Node): void;
    removeFromParent(): void;
    removeAllChildren(): void;
    destroy(): boolean;
    destroyAllChildren(): void;
    getChildByName(name: string): Node | null;
    getComponent<T extends Component>(type: new (...args: any[]) => T): T | null;
    addComponent<T extends Component>(type: new (...args: any[]) => T): T;
    getPosition(out?: Vec3): Vec3;
    setPosition(pos: Vec3): void;
    setPosition(x: number, y: number, z?: number): void;
    setScale(scale: Vec3): void;
    setScale(x: number, y: number, z?: number): void;
    setRotationFromEuler(x: number, y: number, z: number): void;
    getSiblingIndex(): number;
    setSiblingIndex(index: number): void;
    on(type: string, callback: (...args: any[]) => void, target?: unknown): void;
    off(type: string, callback?: (...args: any[]) => void, target?: unknown): void;
  }

  export class Scene extends Node {}

  export class Component {
    node: Node;
    enabled: boolean;
    readonly isValid: boolean;
    getComponent<T extends Component>(type: new (...args: any[]) => T): T | null;
    addComponent<T extends Component>(type: new (...args: any[]) => T): T;
    scheduleOnce(callback: () => void, delay?: number): void;
    unscheduleAllCallbacks(): void;
  }

  export class UITransform extends Component {
    width: number;
    height: number;
    contentSize: Size;
    setContentSize(width: number, height: number): void;
    setContentSize(size: Size): void;
    convertToNodeSpaceAR(worldPoint: Vec3, out?: Vec3): Vec3;
    convertToWorldSpaceAR(nodePoint: Vec3, out?: Vec3): Vec3;
  }

  export class UIOpacity extends Component {
    opacity: number;
  }

  export class Label extends Component {
    static HorizontalAlign: { LEFT: number; CENTER: number; RIGHT: number };
    static VerticalAlign: { TOP: number; CENTER: number; BOTTOM: number };
    static Overflow: { NONE: number; CLAMP: number; SHRINK: number; RESIZE_HEIGHT: number };
    string: string;
    font: Font | null;
    fontSize: number;
    lineHeight: number;
    color: Color;
    isBold: boolean;
    horizontalAlign: number;
    verticalAlign: number;
    overflow: number;
    enableWrapText: boolean;
  }

  export class Graphics extends Component {
    lineWidth: number;
    strokeColor: Color;
    fillColor: Color;
    clear(): void;
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    rect(x: number, y: number, w: number, h: number): void;
    roundRect(x: number, y: number, w: number, h: number, r: number): void;
    circle(cx: number, cy: number, r: number): void;
    fill(): void;
    stroke(): void;
  }

  export class ProgressBar extends Component {
    progress: number;
    totalLength: number;
  }

  export class Sprite extends Component {
    static Type: {
      SIMPLE: number;
      SLICED: number;
      TILED: number;
      FILLED: number;
    };
    static SizeMode: {
      CUSTOM: number;
      TRIMMED: number;
      RAW: number;
    };
    spriteFrame: SpriteFrame | null;
    type: number;
    sizeMode: number;
    color: Color;
    trim: boolean;
  }

  export namespace AssetManager {
    export interface Bundle {
      name: string;
      load<T extends Asset>(
        paths: string,
        type: new (...args: any[]) => T,
        onComplete?: (err: Error | null, data: T) => void
      ): void;
      load<T extends Asset>(
        paths: string,
        onComplete?: (err: Error | null, data: T) => void
      ): void;
    }
  }

  export const assetManager: {
    getBundle(name: string): AssetManager.Bundle | null;
    loadBundle(
      nameOrUrl: string,
      onComplete?: (err: Error | null, bundle: AssetManager.Bundle) => void
    ): void;
  };

  export class AudioSource extends Component {
    clip: AudioClip | null;
    volume: number;
    loop: boolean;
    play(): void;
    stop(): void;
    playOneShot(clip: AudioClip, volumeScale?: number): void;
  }

  export class NodePool {
    size(): number;
    get(...args: unknown[]): Node | null;
    put(obj: Node): void;
    clear(): void;
  }

  export function instantiate(original: Prefab | Node): Node;

  export interface ITweenOption {
    easing?: string | ((k: number) => number);
    onUpdate?: (target?: any, ratio?: number) => void;
    onComplete?: (target?: any) => void;
  }

  export class Tween<T = any> {
    static stopAllByTarget(target: unknown): void;
    to(duration: number, props: Partial<T> & Record<string, any>, opts?: ITweenOption): this;
    by(duration: number, props: Partial<T> & Record<string, any>, opts?: ITweenOption): this;
    delay(duration: number): this;
    call(callback: () => void): this;
    set(props: Partial<T> & Record<string, any>): this;
    repeat(repeatTimes: number, embedTween?: Tween<T>): this;
    repeatForever(embedTween?: Tween<T>): this;
    union(): this;
    start(): this;
    stop(): this;
  }

  export function tween<T = any>(target?: T): Tween<T>;

  export const director: {
    getScene(): Scene | null;
    loadScene(sceneName: string, onLaunched?: () => void): boolean;
    addPersistRootNode(node: Node): void;
    removePersistRootNode(node: Node): void;
  };

  export class Game {
    static readonly EVENT_SHOW: string;
    static readonly EVENT_HIDE: string;
  }

  export const game: {
    on(type: string, callback: (...args: any[]) => void, target?: unknown): void;
    off(type: string, callback?: (...args: any[]) => void, target?: unknown): void;
  };

  export const sys: {
    localStorage: {
      getItem(key: string): string | null;
      setItem(key: string, value: string): void;
      removeItem(key: string): void;
    };
    isBrowser: boolean;
    platform: string;
  };
}
