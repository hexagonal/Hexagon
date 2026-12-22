import Foundations.Defaults.Free
import Foundations.Defaults.Evidence

namespace Limits
open Param

-- This is Lean mathematics, deliberately non-executable. A theorem about
-- *all Lean functions* of the signature would be false.
noncomputable def oracle (A : Type) (_ : Unit) : Option A := by
  classical
  exact if h : Nonempty A then some (Classical.choice h) else none

theorem leanCounterexample : oracle Unit () = some () ∧ oracle Empty () = none := by
  classical
  simp [oracle]
  exact ⟨⟨()⟩, fun ⟨e⟩ => nomatch e⟩

-- Even when no value can be forged, a type-specific primitive may fail
-- selectively. The surface schematic type by itself is insufficient.
def denied : Error := ⟨.fault, 17, "denied"⟩
def useForeign : Tm [.arr .unit (.opt .hole)] (.opt .hole) :=
  .app (.var .z) .unit

theorem untrusted (n : Nat) :
    invoke useForeign false n Unit (fun _ => .fail denied) = .fail denied ∧
    invoke useForeign false n String (fun _ => .ret none) = .ret none :=
  ⟨rfl,rfl⟩

theorem incompatible :
    ¬ Rel .exact (@never Unit String) (.arr .unit (.opt .hole))
          (fun _ => .fail denied) (fun _ => .ret none) := by
  intro h
  have bad := h () () rfl
  cases bad

-- A zero operation supplies an actual abstract value. The expression
-- can immediately observe it using a second method; no typecase needed.
def zeroThenShow : Tm [.arr .unit .hole, .arr .hole .text] .text :=
  .app (.var (.s .z)) (.app (.var .z) .unit)

def withZero (x : A) (showA : A → String) : Env A [.arr .unit .hole, .arr .hole .text] :=
  push (a := .arr .unit .hole)
    (push (a := .arr .hole .text) (nilEnv A) (fun a => .ret (showA a))) (fun _ => .ret x)

theorem observableZero (n : Nat) :
    eval false n (withZero (0 : Nat) toString) zeroThenShow = .ret "0" ∧
    eval false n (withZero false (fun b => if b then "True" else "False")) zeroThenShow =
       .ret "False" := by
  exact ⟨rfl,rfl⟩

-- Passing evidence for a consumer of a container differs from passing
-- evidence for a consumer of the hidden element.
def label : Tm [.arr (.vec .hole) .text] .text := .app (.var .z) .nil

theorem named (n : Nat) :
    invoke label false n Int (fun _ => .ret "ints") = .ret "ints" ∧
    invoke label false n String (fun _ => .ret "texts") = .ret "texts" :=
  ⟨rfl,rfl⟩

-- If a cache hit suppresses a debug event, even an identical *normal
-- value* is not enough to preserve development traces.
def hit (same : Bool) : Run Unit :=
  if same then .ret () else .emit (.diagnostic "computed") (.ret ())
theorem cacheTrace : events (hit (false == true)) ≠ events (hit (() == ())) := by decide

-- Observation of representation type can break genericity without
-- returning a different ordinary result.
theorem diagnostic :
    ¬ Sim .exact (Observe.OptRel (@never Unit String))
      (.emit (.diagnostic "Unit") (.ret none)) (.ret none) := by
  intro h
  cases h

-- Monomorphic use of one value in a cell is essential. If a cell could
-- be written at one type and read at another, the boundary would amount
-- to providing a function with the impossible behaviour below.
theorem cannotRetype :
    ¬ Nonempty ((A B : Type) → A → B) := by
  rintro ⟨c⟩
  exact nomatch c Unit Empty ()
end Limits
