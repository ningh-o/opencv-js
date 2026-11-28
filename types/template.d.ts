// TypeScript declarations template for @ningh-o/opencv-js.
//
// dist/index.d.ts is GENERATED from a built artifact by scripts/gen-types.mjs:
// it enumerates the artifact's actual runtime surface (so the declarations can
// never drift from what was published) and merges it with the curated stable
// interfaces below.
//
// Scope rules:
// - The curated interfaces cover the frozen core types (Mat, Point, Rect, ...)
//   that are identical across OpenCV 4.x and 5.x. gen-types.mjs FAILS if any
//   curated class is missing from the artifact, so a renamed upstream type
//   surfaces as a build failure, not as silently stale declarations.
// - Everything else is typed loosely: functions as (...args: any[]) => any,
//   classes as new-able with an index signature, constants as number.
// - Variant-specific APIs (objdetect, dnn, features2d, ...) are generated only
//   when the artifact actually binds them.

export interface Mat {
  readonly rows: number;
  readonly cols: number;
  delete(): void;
  type(): number;
  channels(): number;
  elemSize(): number;
  elemSize1(): number;
  depth(): number;
  empty(): boolean;
  isContinuous(): boolean;
  clone(): Mat;
  roi(rect: Rect): Mat;
  convertTo(m: Mat, rtype: number, alpha?: number, beta?: number): void;
  assignTo(m: Mat, type?: number): void;
  total(): number;
  size(): Size;
  adjustROI(dtop: number, dbottom: number, dl: number, dr: number): Mat;
  at(row: number, col: number): number;
  ucharAt(row: number, col?: number): number;
  charAt(row: number, col?: number): number;
  shortAt(row: number, col?: number): number;
  ushortAt(row: number, col?: number): number;
  intAt(row: number, col?: number): number;
  floatAt(row: number, col?: number): number;
  doubleAt(row: number, col?: number): number;
  readonly data: Uint8Array;
  readonly data8S: Int8Array;
  readonly data16S: Int16Array;
  readonly data16U: Uint16Array;
  readonly data32S: Int32Array;
  readonly data32F: Float32Array;
  readonly data64F: Float64Array;
}

export interface MatVector {
  size(): number;
  get(i: number): Mat;
  set(i: number, mat: Mat): void;
  push_back(mat: Mat): void;
  delete(): void;
}

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RotatedRect {
  angle: number;
  size: Size;
  center: Point;
  points(): Point[];
  boundingRect(): Rect;
}

export interface Scalar {
  /** [v0, v1, v2, v3] channel values */
  readonly value: number[];
}

export interface TermCriteria {
  type: number;
  maxCount: number;
  epsilon: number;
}

export interface Algorithm {
  clear(): void;
  save(filename: string): void;
  getDefaultName(): string;
  delete(): void;
}

export interface CvModule {
  /* @GENERATED_MEMBERS@ */

  /**
   * Every exported OpenCV.js API member is reachable here, including the
   * variant-specific ones (objdetect, dnn, features2d, ...) that these
   * declarations do not type explicitly.
   */
  [name: string]: any;
}

declare const cvModule: Promise<CvModule>;
export default cvModule;
