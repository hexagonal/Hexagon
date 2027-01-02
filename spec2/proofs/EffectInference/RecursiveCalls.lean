import EffectInference.Written
namespace Dep.Param
open Dep.Knot
-- A recursive call supplies q for both f and q. The quiet limit
-- means the recursive invocation is bare, whatever f did on entry.
def quietEdge : Expr 2 1 := .call 0 fun _ => .invoke 1
def loop (m : Bool) : Block 2 1 := fun _ =>
  .either (marked true (.invoke 0)) (marked m quietEdge)
def domains : Ties.Scheme 2 := Ties.direct (single 0) (single 0) []
def accepted (m : Bool) (d : Axis) :=
  Ties.works (graph (loop m) d (fun _ i => i) domains)

theorem edgeBare : accepted false .world ∧ accepted false .failure := by decide
theorem edgeBang : ¬ accepted true .world ∧ ¬ accepted true .failure := by decide
theorem edgeSafe (m : Bool) (d : Axis) (z : Env 2) (q : z 1 = false)
    (cb : Allowed 2) (ok : bounded d cb z) (fuel : Nat) (o : Obs)
    (r : run (unfoldAt (loop m) fuel) cb quietEdge o) : o.bit d = false := by
  have t : effect (loop m) d quietEdge z = false := by
    cases m <;> cases d <;>
      change (z 1 || (z 1 || (z 1 || false))) = false <;> simp [q]
  exact Bool.eq_false_iff.mpr fun a =>
    Bool.false_ne_true (t.symm.trans (bodySound _ _ _ (Knot.sound _ _ _) _ _ ok _ _ r a))

-- go(g,h) calls g(h) or recurs with the known runner and h.
-- The receiving domain of g is the permission of h (column 1).
abbrev H := E 2 2 1
def again : H := .call 0 fun i => if i = 0 then .perm 1 else .arg 1
def high : G 2 2 1 := fun _ => .join (.arg 0) again
def caps (i : Fin 2) : Code 2 := ⟨false,single i⟩
def want (e : H) (v : Bool) : Test 2 2 1 :=
  if v then ⟨caps,.const true,e⟩ else ⟨caps,e,.const false⟩
def tests (loud : Bool) : List (Test 2 2 1) :=
  [want (.arg 0) true, want again loud, ⟨caps,.perm 1,.perm 0⟩,
    ⟨caps,.arg 1,.perm 1⟩]
def facts (loud : Bool) := (tests loud).map (compile high)

theorem changedReceiver :
    accepts (facts true) ∧ pick (facts true) 1 = true ∧
    (publish high 0 (pick (facts true))).run zero = true ∧
    accepts (facts false) ∧ pick (facts false) 1 = false ∧
    (publish high 0 (pick (facts false))).run zero = false ∧
    (publish high 0 (pick (facts false))).run (single 0) = true := by decide

-- If h must be quiet, runner still fits. A fresh k => k!() checked
-- under the receiving slot's quiet limit has an extra live obligation.
def hushH : Test 2 2 1 := want (.arg 1) false
def liveK : Test 2 2 1 := want (.perm 1) true
theorem freshCheck :
    accepts ((hushH :: tests false).map (compile high)) ∧
    ¬ accepts ((liveK :: hushH :: tests false).map (compile high)) ∧
    ¬ accepts ((hushH :: tests true).map (compile high)) := by decide

-- Extra equation D for the input contract of g:
--   go(g,h) = g
--   D = (seed ? permission(h) : false) OR go(D,permission(h)).
-- The function invokes g on a thunk that calls go(runner,h).
-- With no direct g(h) use, D = D has no independent source.
def ask : E 2 2 2 := .call 1 fun _ => .const false
def inner : E 2 2 2 := .call 0 fun i => if i = 0 then ask else .perm 1
def feedback (seed : Bool) : G 2 2 2 := fun j =>
  if j = 0 then .arg 0 else .join (if seed then .perm 1 else .const false) inner

theorem circular :
    (row (feedback false) ask caps).run allOn = false ∧
    (row (feedback false) inner caps).run allOn = false ∧
    (row (feedback true) ask caps).run allOn = true ∧
    (row (feedback true) inner caps).run (single 0) = false ∧
    (publish (feedback true) 0 allOn).run zero = false := by decide
end Dep.Param
