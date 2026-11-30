import { describe, expect, test } from "vitest";

import { compileMain, runMain } from "../support/test-project.js";

/**
 * A compiler-built dictionary carries every base slot its constraint declares
 * (`spec/constraints.md` §6; issue #1654).
 *
 * A dictionary holds its base constraints' dictionaries in its slots, so a
 * body under `<t: Ord>` reaches `==` as `t`'s `Ord` dictionary's `Eq` slot.
 * Written and derived instances always filled it (`{ Eq: __Eq_P, … }`), and
 * so did the structural `Hash` dictionary; the structural `Ord` dictionary the
 * compiler builds at a tuple, a record, `Unit`, `Bool` and `Vector` did not,
 * so every such program compiled and threw `Cannot read properties of
 * undefined (reading 'equals')` at the first `==` or `!=`.
 *
 * The constraints with a base are `Ord` and `Hash` over `Eq`, and the numeric
 * tower (`Signed`, `Frac`, `Pow`, `FromBigInt`, `FromDec`, `Real`,
 * `Integral`). Only `Ord` and `Hash` ever get a compiler-built dictionary —
 * `Eq`, `Ord`, `Show`, `Hash` structurally at tuples, records and `Vector`,
 * `Eq`/`Show`/`Hash` at `Set` and `Map`, the four derivable ones at the pinned
 * `Bool`, and `Concat` at `Vector`, which has no base. The tower is honored
 * only by written instances at the numeric primitives; those are run below as
 * a control.
 *
 * Every case reaches the base slot from **generic** code, because a ground
 * `==` takes `Eq` evidence of its own and never reads the slot. Every program
 * is textually distinct: two programs whose emitted JavaScript is identical
 * share one module instance.
 */

const run = (body: string): Promise<Record<string, unknown>> => runMain("module Main\n\n" + body);

/** `same`/`differ` under one bound, reaching `Eq` through it. */
const through = (bound: string, suffix: string): string =>
  `let same${suffix}<t: ${bound}>(x: t, y: t): Bool = x == y\n` +
  `let differ${suffix}<t: ${bound}>(x: t, y: t): Bool = x != y\n`;

describe("the structural `Ord` dictionary has its `Eq` slot", () => {
  test("the issue's program runs (#1654)", async () => {
    const exports = await run(
      "let same<t: Ord>(x: t, y: t): Bool = x == y\n" +
        "export let out: Bool = same((1, 2), (1, 2))\n",
    );
    expect(exports.out).toBe(true);
  });

  test("at tuples, `Unit`, `Bool`, records and `Vector`, through `==` and `!=`", async () => {
    const exports = await run(
      through("Ord", "O") +
        "export let pairEq: Bool = sameO((1, 2), (1, 2))\n" +
        "export let pairEqFalse: Bool = sameO((1, 2), (1, 3))\n" +
        "export let pairNe: Bool = differO((1, 2), (1, 3))\n" +
        "export let pairNeFalse: Bool = differO((1, 2), (1, 2))\n" +
        'export let triple: Bool = sameO((1, "a", True), (1, "a", True))\n' +
        "export let unitEq: Bool = sameO((), ())\n" +
        "export let unitNe: Bool = differO((), ())\n" +
        "export let boolEq: Bool = sameO(True, True)\n" +
        "export let boolNe: Bool = differO(True, False)\n" +
        "export let boolEqFalse: Bool = sameO(True, False)\n" +
        "export let recordEq: Bool = sameO({a = 1, b = True}, {a = 1, b = True})\n" +
        "export let recordNe: Bool = differO({a = 1, b = True}, {a = 1, b = False})\n" +
        "export let vectorEq: Bool = sameO([1, 2], [1, 2])\n" +
        "export let vectorNe: Bool = differO([1, 2], [1, 2, 3])\n" +
        "export let vectorEmpty: Bool = sameO([], [1])\n",
    );
    expect(exports).toMatchObject({
      pairEq: true,
      pairEqFalse: false,
      pairNe: true,
      pairNeFalse: false,
      triple: true,
      unitEq: true,
      unitNe: false,
      boolEq: true,
      boolNe: true,
      boolEqFalse: false,
      recordEq: true,
      recordNe: true,
      vectorEq: true,
      vectorNe: true,
      vectorEmpty: false,
    });
  });

  test("nested structure, and components with written instances", async () => {
    const exports = await run(
      through("Ord", "N") +
        "export let nested: Bool = sameN((1, (True, [2])), (1, (True, [2])))\n" +
        "export let nestedNe: Bool = differN((1, (True, [2])), (1, (True, [3])))\n" +
        "export let units: Bool = sameN([(), ()], [(), ()])\n" +
        "export let unitsNe: Bool = differN([(), ()], [()])\n" +
        "export let vectors: Bool = sameN([[1], [2, 3]], [[1], [2, 3]])\n" +
        "export let vectorsNe: Bool = differN([[1], [2, 3]], [[1], [2, 4]])\n" +
        'export let recordInTuple: Bool = sameN((1, {k = "x"}), (1, {k = "x"}))\n' +
        "export let floats: Bool = sameN((1.5, 2), (1.5, 2))\n" +
        "export let decs: Bool = sameN((1.5d, 2n), (1.50d, 2n))\n" +
        'export let rats: Bool = differN((1//2, "s"), (2//4, "s"))\n' +
        "let nan: Float = 0.0 / 0.0\n" +
        "export let nanThrough: Bool = sameN((nan, 1), (nan, 1))\n" +
        "export let nanDirect: Bool = (nan, 1) == (nan, 1)\n",
    );
    expect(exports).toMatchObject({
      nested: true,
      nestedNe: true,
      units: true,
      unitsNe: true,
      vectors: true,
      vectorsNe: true,
      recordInTuple: true,
      floats: true,
      decs: true,
      rats: false,
    });
    // The slot is `Eq` at the same type, so it answers what `==` there does.
    expect(exports.nanThrough).toBe(exports.nanDirect);
  });

  test("built in generic code over a bound variable, and passed on as `Eq`", async () => {
    const exports = await run(
      "let inner<t: Ord>(x: t, y: t): Bool = (x, 1) == (y, 1)\n" +
        "let wrapped<t: Ord>(x: t, y: t): Bool = [x] != [y]\n" +
        "let eqOnly<u: Eq>(x: u, y: u): Bool = x == y\n" +
        "let lower<t: Ord>(x: t, y: t): Bool = eqOnly((x, x), (y, y))\n" +
        "export let innerBool: Bool = inner(True, True)\n" +
        "export let innerPair: Bool = inner((1, 2), (1, 2))\n" +
        "export let wrappedPair: Bool = wrapped((1, 2), (1, 3))\n" +
        "export let lowerUnit: Bool = lower((), ())\n" +
        "export let lowerInt: Bool = lower(1, 2)\n" +
        "export let lowerVector: Bool = lower([True], [True])\n",
    );
    expect(exports).toMatchObject({
      innerBool: true,
      innerPair: true,
      wrappedPair: true,
      lowerUnit: true,
      lowerInt: false,
      lowerVector: true,
    });
  });

  test("beneath a derived `Ord`, and as the argument of a written parameterized one", async () => {
    const exports = await run(
      "record P derives (Eq, Ord) = {a: (Int, Bool), v: Vector(Unit)}\n" +
        "union Box(a) derives (Eq) = Box(a)\n" +
        "honor<a: Ord> Ord<Box(a)> =\n" +
        "    compare(left, right) = match (left, right) with\n" +
        "        (Box(x), Box(y)) => Ord.compare(x, y)\n" +
        through("Ord", "D") +
        "export let tupleOfP: Bool = sameD((P({a = (1, True), v = []}), 2), (P({a = (1, True), v = []}), 2))\n" +
        "export let tupleOfPNe: Bool = differD((P({a = (1, True), v = [()]}), 2), (P({a = (1, False), v = [()]}), 2))\n" +
        "export let boxPair: Bool = sameD(Box((1, 2)), Box((1, 2)))\n" +
        "export let boxPairNe: Bool = differD(Box((1, 2)), Box((1, 3)))\n" +
        "export let boxBool: Bool = sameD(Box(True), Box(True))\n" +
        "export let pairOfBox: Bool = sameD((Box(True), 1), (Box(True), 1))\n",
    );
    expect(exports).toMatchObject({
      tupleOfP: true,
      tupleOfPNe: true,
      boxPair: true,
      boxPairNe: true,
      boxBool: true,
      pairOfBox: true,
    });
  });

  test("a user constraint over `Ord`, honored at `Bool`, reaches `Eq` through two slots", async () => {
    const exports = await run(
      "constraint Keyed<a: Ord> =\n" +
        "    key(value: a) -> Int\n" +
        "honor Keyed<Bool> =\n" +
        "    key(value) = 1\n" +
        through("Keyed", "K") +
        "let lessK<t: Keyed>(x: t, y: t): Bool = x < y\n" +
        "export let k: Bool = sameK(True, True)\n" +
        "export let kFalse: Bool = sameK(True, False)\n" +
        "export let kNe: Bool = differK(True, False)\n" +
        "export let kLess: Bool = lessK(False, True)\n",
    );
    expect(exports).toMatchObject({ k: true, kFalse: false, kNe: true, kLess: true });
  });

  test("a component's hand-written `Eq` decides, not structural equality", async () => {
    // `M`'s `Eq` and `Ord` both read the payload mod 3, so `M(1)` and `M(4)` are
    // equal and a structural walk over the payload would say they are not. The
    // slot is `Eq` at the same type, so it answers what `==` there does.
    const exports = await run(
      "union M = M(Int)\n" +
        "honor Eq<M> =\n" +
        "    equals(left, right) = match (left, right) with\n" +
        "        (M(x), M(y)) => x.mod(3) == y.mod(3)\n" +
        "honor Ord<M> =\n" +
        "    compare(left, right) = match (left, right) with\n" +
        "        (M(x), M(y)) => Ord.compare(x.mod(3), y.mod(3))\n" +
        through("Ord", "M") +
        "export let pairSame: Bool = sameM((M(1), 1), (M(4), 1))\n" +
        "export let pairDiffer: Bool = differM((M(1), 1), (M(4), 1))\n" +
        "export let pairDirect: Bool = (M(1), 1) == (M(4), 1)\n" +
        "export let pairApart: Bool = sameM((M(1), 1), (M(2), 1))\n" +
        "export let pairApartDiffer: Bool = differM((M(1), 1), (M(2), 1))\n" +
        "export let pairApartDirect: Bool = (M(1), 1) == (M(2), 1)\n" +
        "export let vectorSame: Bool = sameM([M(1), M(2)], [M(4), M(5)])\n" +
        "export let vectorDiffer: Bool = differM([M(1), M(2)], [M(4), M(5)])\n" +
        "export let vectorDirect: Bool = [M(1), M(2)] == [M(4), M(5)]\n",
    );
    expect(exports).toMatchObject({
      pairSame: true,
      pairDiffer: false,
      pairDirect: true,
      pairApart: false,
      pairApartDiffer: true,
      pairApartDirect: false,
      vectorSame: true,
      vectorDiffer: false,
      vectorDirect: true,
    });
  });

  test("the hoisted literal names its `Eq` slot", () => {
    const project = compileMain(
      "module Main\n\n" +
        "let sameS<t: Ord>(x: t, y: t): Bool = x == y\n" +
        "export let out: Bool = sameS((1, True), (1, True))\n",
    );
    expect(project.diagnostics).toEqual([]);
    const javascript = project.modules.find(({ source }) => source.path === "/main.hex")!
      .javascript.text;
    expect(javascript).toContain(
      "const __Ord_Int_Bool = ({ Eq: { equals: (__left, __right) => " +
        "__left[0] === __right[0] && __left[1] === __right[1], notEquals: ",
    );
  });
});

describe("the structural `Hash` dictionary's `Eq` slot (a control)", () => {
  test("at every structural form, through `==` and `!=`", async () => {
    const exports = await run(
      through("Hash", "H") +
        "export let pair: Bool = sameH((1, 2), (1, 2))\n" +
        "export let pairNe: Bool = differH((1, 2), (1, 3))\n" +
        "export let unit: Bool = sameH((), ())\n" +
        "export let bool: Bool = sameH(False, False)\n" +
        "export let boolNe: Bool = differH(False, True)\n" +
        "export let vector: Bool = sameH([1, 2], [1, 2])\n" +
        "export let record: Bool = sameH({a = 1}, {a = 1})\n" +
        "export let set: Bool = sameH(Set.add(Set.empty, 1), Set.add(Set.empty, 1))\n" +
        'export let map: Bool = sameH(Map.set(Map.empty, 1, "a"), Map.set(Map.empty, 1, "a"))\n' +
        'export let mapNe: Bool = differH(Map.set(Map.empty, 1, "a"), Map.set(Map.empty, 1, "b"))\n' +
        "export let nested: Bool = sameH((1, (True, [Set.add(Set.empty, ())])), (1, (True, [Set.add(Set.empty, ())])))\n" +
        "export let mapOfPairs: Bool = sameH(Map.set(Map.empty, (1, True), [()]), Map.set(Map.empty, (1, True), [()]))\n",
    );
    expect(exports).toMatchObject({
      pair: true,
      pairNe: true,
      unit: true,
      bool: true,
      boolNe: true,
      vector: true,
      record: true,
      set: true,
      map: true,
      mapNe: true,
      nested: true,
      mapOfPairs: true,
    });
  });
});

describe("the numeric tower's base slots, at written instances (a control)", () => {
  test("`Real`, `Integral`, `Frac`, `Pow`, `FromDec` and `FromBigInt` reach their bases", async () => {
    const exports = await run(
      "let realT<t: Real>(x: t, y: t): Bool = x + y < y + x or x == y\n" +
        "let integralT<t: Integral>(x: t, y: t): Bool = x * y > x + y and x != y\n" +
        "let fracT<t: (Eq, Frac)>(x: t, y: t): t = (x - y) / y + x\n" +
        "let powT<t: Pow>(x: t): t = x + x * x\n" +
        "let fromDecT<t: FromDec>(x: t, y: t): t = -(x + y) * y\n" +
        "let fromBigT<t: FromBigInt>(x: t): t = x - (-x)\n" +
        "let natOne: Nat = 1\n" +
        "export let realInt: Bool = realT(1, 1)\n" +
        "export let realFloat: Bool = realT(1.5, 1.5)\n" +
        "export let realBig: Bool = realT(1n, 1n)\n" +
        "export let realDec: Bool = realT(1.5d, 1.50d)\n" +
        "export let realRat: Bool = realT(1//2, 2//4)\n" +
        "export let realNat: Bool = realT(natOne, natOne)\n" +
        "export let integralInt: Bool = integralT(3, 4)\n" +
        "export let integralBig: Bool = integralT(3n, 4n)\n" +
        "export let fracFloat: Float = fracT(1.5, 2.0)\n" +
        "export let fracRat: Bool = fracT(1//2, 3//4) == 1//6\n" +
        "export let powInt: Int = powT(3)\n" +
        "export let fromDecRat: Bool = fromDecT(1//2, 1//3) == -5//18\n" +
        "export let fromBigBig: BigInt = fromBigT(2n)\n",
    );
    expect(exports).toMatchObject({
      realInt: true,
      realFloat: true,
      realBig: true,
      realDec: true,
      realRat: true,
      realNat: true,
      integralInt: true,
      integralBig: true,
      fracFloat: 1.25,
      fracRat: true,
      powInt: 12,
      fromDecRat: true,
      fromBigBig: 4n,
    });
  });
});
