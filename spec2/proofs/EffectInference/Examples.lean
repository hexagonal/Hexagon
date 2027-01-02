import EffectInference.Duties
namespace Dep.Knot
open Dep.Ties
variable {n k : Nat}

def marked (bit : Bool) (p : Expr n k) := Expr.require (fun _ => some bit) p
def silent : Expr n k := .prim ⟨[],.done⟩
def save : Expr n k := .prim ⟨[1],.raised⟩
def openHeader : Scheme 1 := requireBit ⟨false,single 0⟩ (some true)
def silentHeader : Scheme 1 := requireBit ⟨false,single 0⟩ (some false)
def one : Layout 1 1 1 := fun _ i => i
def test (g : Block 1 1) (h : Scheme 1) :=
  works (graph g .world one h) && works (graph g .failure one h)
def go (arg : Expr 1 1) (b : Bool) : Block 1 1 := fun _ =>
  .either (marked true (.invoke 0)) (marked b (.call 0 fun _ => arg))
def wrap : Expr 1 1 := marked true (.invoke 0)

theorem wrapped :
    test (go wrap true) openHeader ∧
    sol (go wrap true) .world 0 zero = false ∧
    sol (go wrap true) .failure 0 allOn = true := by decide

theorem change :
    test (go save true) openHeader ∧
    sol (go save true) .world 0 zero ∧ sol (go save true) .failure 0 zero ∧
    test (go silent false) openHeader ∧ ¬ test (go silent true) openHeader ∧
    sol (go silent false) .world 0 zero = false ∧ sol (go silent false) .world 0 allOn := by
  decide

def cycleOnly (loud : Bool) (arg : Expr 1 1) : Block 1 1 := fun _ =>
  .either silent (marked loud (.call 0 fun _ => arg))
theorem noSelfSupport :
    test (cycleOnly false (.invoke 0)) openHeader ∧
    ¬ test (cycleOnly true (.invoke 0)) openHeader ∧
    test (cycleOnly false save) openHeader ∧
    ¬ test (cycleOnly false save) silentHeader ∧
    ¬ test (cycleOnly false (marked false save)) openHeader := by decide

def guardGo (loud : Bool) : Block 1 1 := fun _ =>
  let recursive := Expr.require (fun d => some (d == .world)) (.call 0 fun _ => save)
  let protectedBody := Expr.either (marked loud (.invoke 0)) recursive
  .protect true (.require (fun d => if d == .failure then some true else none) protectedBody) silent
theorem covered :
    test (guardGo true) openHeader ∧ ¬ test (guardGo false) openHeader ∧
    sol (guardGo true) .world 0 zero ∧ sol (guardGo true) .failure 0 allOn = false := by decide

def pair : Layout 1 2 2 := fun j _ => j
def mutualGo (first : Fin 2) (arg : Expr 1 2) (loud : Bool) : Block 1 2 := fun j =>
  if j = first then
    .either (marked true (.invoke 0)) (marked loud (.call (1 - first) fun _ => arg))
  else marked true (.call first fun _ => .invoke 0)
def both (g : Block 1 2) := works (graph g .world pair empty)
theorem mutualCases :
    both (mutualGo 0 (marked true (.invoke 0)) true) ∧
    both (mutualGo 1 (marked true (.invoke 0)) true) ∧
    both (mutualGo 0 silent false) ∧ both (mutualGo 1 silent false) ∧
    ¬ both (mutualGo 0 silent true) ∧ ¬ both (mutualGo 1 silent true) := by decide

-- A silent limit on B propagates to A even with no invocations of
-- either callback anywhere. Output effects alone cannot force this.
def back : Block 1 2 := fun j => if j = 0 then
    marked false (.call 1 fun _ => .invoke 0)
  else marked false (.call 0 fun _ => .invoke 0)
def limitB : Scheme 2 := requireBit ⟨false,single 1⟩ (some false)
def demandA : Scheme 2 := requireBit ⟨false,single 0⟩ (some true)
theorem backPressure :
    both back ∧ top (graph back .world pair empty) 0 = true ∧
    works (graph back .world pair limitB) ∧
    top (graph back .world pair limitB) 0 = false ∧
    top (graph back .world pair limitB) 1 = false ∧
    ¬ works (graph back .world pair (plus limitB demandA)) := by decide
end Dep.Knot
