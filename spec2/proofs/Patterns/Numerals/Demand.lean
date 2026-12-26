import Matching.Views
import Patterns.Numerals.Overlap
namespace NumericDemand
open Outcome
variable {K : Type}

-- A classifier at a fixed position. Each computation contains both numeral
-- construction and Eq. They have no world effects and no expected failure.
def test {A : Type} (make : K → Outcome A) (eq : A → A → Outcome Bool)
    (x : A) (k : K) : Outcome Bool :=
  Views.thenDo (make k) (eq x)

def scan (obs : K → Outcome Bool) : List K → Outcome (Option K)
  | [] => .done none
  | k::ks => Views.thenDo (obs k) fun b => if b then .done (some k) else scan obs ks

def reply (obs : K → Outcome Bool) (k : K) : Bool :=
  match obs k with
  | .done b => b
  | _ => false

-- A normal result has exactly the same first match as a valuation used by
-- static analysis. Completing unreached/abnormal tests by false is logical
-- only and does not make these tests safe to run speculatively.
theorem normal (obs : K → Outcome Bool) (ks : List K) (hit : Option K)
    (h : scan obs ks = .done hit) : Overlap.first ks (reply obs) = hit := by
  induction ks with
  | nil =>
    cases h
    rfl
  | cons k ks ih =>
    cases e : obs k with
    | done b =>
      cases b with
      | true =>
        simp [scan,e,Views.thenDo] at h
        simp [Overlap.first,List.find?,reply,e,h]
      | false =>
        simp [scan,e,Views.thenDo] at h
        unfold Overlap.first at *
        rw [List.find?_cons]
        simpa only [reply,e, Bool.false_eq_true, ↓reduceIte] using ih h
    | _ => simp [scan,e,Views.thenDo] at h

theorem first_success (obs : K → Outcome Bool) (k : K) (ks : List K)
    (h : obs k = .done true) : scan obs (k::ks) = .done (some k) := by
  simp [scan,h,Views.thenDo]
theorem first_fault (obs : K → Outcome Bool) (k : K) (ks : List K) (n : Nat)
    (h : obs k = .fault n) : scan obs (k::ks) = .fault n := by
  simp [scan,h,Views.thenDo]
theorem first_loop (obs : K → Outcome Bool) (k : K) (ks : List K)
    (h : obs k = .diverges) : scan obs (k::ks) = .diverges := by
  simp [scan,h,Views.thenDo]

-- If a comparison fails before its guard, try the next alternative.
-- Putting one shared guard outside the alternatives commits too soon.
def literal (x y : Option Nat) := x == some 0 || y == some 0
def moved (x y : Option Nat) := (x.or y) == some 0
theorem guard_change :
    literal (some 3) (some 0) = true ∧ moved (some 3) (some 0) = false := by decide

-- A comparison must use the original subject as the left operand.
-- When make faults no Eq invocation can mask the outcome.
theorem construction_fault {A : Type} (make : K → Outcome A) (eq : A → A → Outcome Bool)
    (x : A) (k : K) (n : Nat) (h : make k = .fault n) :
    test make eq x k = .fault n := by simp [test, h, Views.thenDo]
end NumericDemand
