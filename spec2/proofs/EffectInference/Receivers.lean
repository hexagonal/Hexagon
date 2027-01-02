import EffectInference.RecursiveCalls
namespace Dep.Values
open Dep.Param

-- P and D are wide. E is a permission on what w may hand to g.
-- A fully written wide type fixes E, even when the body needs less.
def bit (i : Fin 3) : Code 3 := ⟨false,single i⟩
def yes : Code 3 := ⟨true,zero⟩
def no : Code 3 := ⟨false,zero⟩
def outer : Rules 3 := [⟨yes,bit 0⟩,⟨yes,bit 1⟩]
def narrow : Bound 3 := ⟨bit 2,no⟩
def fixed : Bound 3 := ⟨yes,bit 2⟩

theorem writtenDepth :
    accepts (narrow :: outer) ∧ pick (narrow :: outer) 2 = false ∧
    ¬ accepts (fixed :: narrow :: outer) ∧ accepts (fixed :: outer) := by decide

-- Supplying a saving thunk is admitted by a written wide receiver.
-- A strict consumer requires that the thunk be silent.
def canHand (e h : Bool) : Prop := h → e
theorem witness : canHand true true ∧ ¬ canHand false true := by
  exact ⟨id,fun f => Bool.false_ne_true (f rfl)⟩

-- Demand for g1 includes the demand for g2 when g1 fills g2's place.
-- A swap propagates the demand to both without acting as a new source.
def hand (swap : Bool) : G 1 1 2 :=
  fun j => if j = 0 then .call 1 (fun _ => .arg 0)
    else .join (.perm 0) (if swap then .call 0 (fun _ => .arg 0) else .const false)
theorem swapDemand :
    (Param.publish (hand true) 0 allOn).run zero ∧ (Param.publish (hand true) 1 allOn).run zero ∧
    (Param.publish (hand false) 0 allOn).run zero ∧
    (Param.publish (hand true) 0 zero).run allOn = false ∧
    (Param.publish (hand true) 1 zero).run allOn = false := by decide

-- Compare a generic identity with an existing invariant read/write port.
-- The cell must not forget the domain when transporting an arrow.
def anyReceiver : Review.Port 1 := ⟨allOn,⟨false,zero⟩⟩
def quietOnly : Review.Port 1 := ⟨zero,⟨false,zero⟩⟩
theorem invariant :
    Review.compare anyReceiver quietOnly ∧
    ¬ Review.compare quietOnly anyReceiver ∧
    ¬ Review.sharedOK anyReceiver quietOnly ∧
    Review.sharedOK (id anyReceiver) anyReceiver := by decide
end Dep.Values
