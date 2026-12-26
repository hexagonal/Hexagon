import Matching.Execution.Laws
import Patterns.Bindings.Gate
namespace Binding
open Ordered
variable {V S E R : Type}

-- A bare binding has no failure continuation. The arbitrary 'miss'
-- below lets us prove that changing one cannot matter.
def start (a : Attempt V) (s : S) (yes : Env V → S → Action S E R)
    (miss : Action S E R) := resume s a (fun env => yes env s) miss

def one (p : Pat V) (yes : Env V → S → Action S E R) : Arm V S E R :=
  ⟨p,fun _ s => ⟨[],s,.ok true⟩,yes⟩

theorem one_arm (w : World V) (s : S) (p : Pat V)
    (body : Env V → S → Action S E R) (miss : S → Action S E R) :
    observe (execute w miss [one p body] s) =
      start (tryPat w w.root [] p) s body (miss s) := by
  rw [correct,source,source]
  simp [one,runGuard,sequence,start]

def Safe (a : Attempt V) := a ≠ .done none

theorem no_exit {a : Attempt V} (safe : Safe a)
    (s : S) (body : Env V → S → Action S E R) (m n : Action S E R) :
    start a s body m = start a s body n := by
  cases a with
  | done x => cases x with
    | some => rfl
    | none => exact False.elim (safe rfl)
  | _ => rfl

theorem exact (a : Attempt V) : Safe a ↔
    ∀ b : Env V → Unit → Action Unit Unit Bool, ∀ x y,
    start a () b x = start a () b y := by
  refine ⟨fun h b x y => no_exit h () b x y,?_⟩
  intro h eq
  rw [eq] at h
  have e := h (fun _ _ => ⟨[],(),.ok true⟩) ⟨[],(),.ok false⟩ ⟨[],(),.ok true⟩
  simp [start,resume] at e

-- Link to the shape model: only normal mismatch needs a coverage witness.
-- A shape abstraction for each source pattern must establish 'faithful'.
theorem from_coverage {q : BindingGate.Site} {k : Visible.Shape → Bool}
    (covered : BindingGate.accepts k q) {a : Attempt V}
    (faithful : a = .done none →
        ∃ x : Check.Value k q.shape, q.pattern (Check.trace q.shape x) = false) :
    Safe a := by
  intro miss
  obtain ⟨x,h⟩ := faithful miss
  have b := (BindingGate.complete k q).mp covered x
  rw [h] at b
  contradiction

theorem fresh (w : World V) (p : Pat V) (yes : Env V → S → Action S E R)
    (miss : S → Action S E R) (s : S) :
    (calls (execute w miss [one p yes] s).events).Nodup := atMostOnce ..

-- Successes make the selected bindings available. A wildcard component
-- after a view does not give permission to erase the view.
theorem unused (w : World V) (s : S) (i tag : Nat)
    (h : w.view i w.root = .fault tag) (miss : S → Action S E R)
    (yes : Env V → S → Action S E R) :
    observe (execute w miss [one (.via i .wild) yes] s) = ⟨[],s,.fault tag⟩ := by
  rw [one_arm]
  simp [tryPat,Views.thenDo,h,start,resume]

-- Bind consecutive formal parameters after argument evaluation and
-- placement. No name may be bound twice, checked separately.
def params (s : S) : List (Attempt V) → (Env V → S → Action S E R) →
    Action S E R → Action S E R
  | [],body,_ => body [] s
  | a::as,body,m => start a s (fun x _ =>
      params s as (fun y => body (x ++ y)) m) m

theorem safe_params (s : S) (as : List (Attempt V)) (ok : ∀ a ∈ as, Safe a)
    (body : Env V → S → Action S E R) (m n : Action S E R) :
    params s as body m = params s as body n := by
  induction as generalizing body with
  | nil => rfl
  | cons a as ih =>
    have tail := ih (fun b p => ok b (List.mem_cons_of_mem _ p))
    simp only [params,tail]
    exact no_exit (ok a List.mem_cons_self) ..

theorem first_fault (s : S) (as : List (Attempt V)) (tag : Nat)
    (body : Env V → S → Action S E R) (m : Action S E R) :
    params s (.fault tag::as) body m = ⟨[],s,.fault tag⟩ := rfl

-- Runtime desugaring. Parameter coverage and let-polymorphism are static.
theorem unary (s : S) (a : Attempt V) (body : Env V → S → Action S E R)
    (m : Action S E R) : params s [a] body m = start a s body m := by
  simp [params,start]
end Binding
