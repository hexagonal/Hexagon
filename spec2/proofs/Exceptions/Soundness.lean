import Exceptions.Frontier
import Exceptions.Rows
namespace Soundness
open Frontier Bridge Eliminate Rows
variable {P E F A B : Type}

-- The tests describe structural successes of unguarded rows. At a catch
-- root, the target "any" is precisely the entire expected channel,
-- including foreign failures. A data wildcard covers faults as well.
def sufficient (root : Bool) (p : Test P) :=
  ∀ h z, finite (bound p) h → gap root p .any h z = false

theorem allHeads (root : Bool) (p : Test P) :
    sufficient root p ↔ ∀ h z, accepts root h z (.any : Test P) → accepts root h z p := by
  constructor
  · intro cert h z hit
    by_cases uncovered : accepts root h z p = true
    · exact uncovered
    have e : ∃ h z, True ∧ gap root p .any h z :=
      ⟨h,z,trivial,by simp [gap,hit,uncovered]⟩
    obtain ⟨d,y,fin,_,g⟩ := (finiteFrontier root p .any (bound p) (Nat.le_refl _)
      (Nat.zero_le _) (fun _ => True) (by intros; trivial)).mp e
    have bad := cert d y fin
    simp [g] at bad
  · intro all h z _
    simp only [gap]
    cases t : accepts root h z (.any : Test P) with
    | false => rfl
    | true => simp [all h z t]

theorem namesInsufficient (root : Bool) (p : Test P) (a : namesOnly p) (z : P) :
    ¬ sufficient root p := by
  intro h
  have yes := (allHeads root p).mp h (.tag .expected (bound p)) z (by cases root <;> rfl)
  have no := futureMiss p a root z .expected _ (Nat.le_refl _)
  simp [yes] at no

-- Link static coverage to effect masking. 'sound' is the interface to
-- the pattern compiler: a structural success gives no fall-through.
-- It does not promise a normal answer. Views can fault or loop.
theorem maskFromCoverage (p : Test P) (classify : E → Head × P)
    (kind : ∀ e, isFault (classify e).1 = false)
    (m : Run E F A) (ok : A → Run E F B)
    (steps : Thrown E F → List (Step E F B))
    (sound : ∀ e, accepts true (classify e).1 (classify e).2 p →
      blocksFallback (steps (.inl e)))
    (base arms : Prop) (hm : raises m → base) (hn : ∀ a, raises (ok a) → arms)
    (hr : ∀ v x, x ∈ steps v → raises x → arms) :
    raises (route m ok (dispatch steps)) → arms ∨ (base ∧ ¬ sufficient true p) := by
  apply failureMask m ok steps base arms (sufficient true p) hm hn hr
  intro cert e
  apply sound e
  apply (allHeads true p).mp cert
  simp [accepts,kind]

-- Discharge the row obligation for a successful, unguarded probe.
theorem commits (t : List Nat) (x : A) (b : A → Run E F B)
    (before after : List (Step E F B)) :
    blocksFallback (before ++ row (t,.ret (some x)) (fun _ => pureRun true) b :: after) := by
  refine ⟨row (t,.ret (some x)) (fun _ => pureRun true) b, by simp, ?_⟩
  cases h : b x with
  | mk u o => cases o <;> simp [row,next,pureRun,h]

theorem wildcardCoversExpected : sufficient true (.any : Test P) :=
  (allHeads _ _).mpr (by intros; assumption)

theorem faultAlone (z : P) : ¬ sufficient true (.faults : Test P) := by
  intro h
  have := (allHeads _ _).mp h .foreign z rfl
  contradiction

-- This fact applies to a variable binding the matched value itself.
-- For a name bound below a constructor use the test at that slot.
def provesFault : Test P → Bool
  | .faults | .named .fault _ _ => true
  | .alt a b => provesFault a && provesFault b
  | _ => false

theorem rethrowEvidence (p : Test P) (h : Head) (root : Bool) (z : P)
    (cert : provesFault p) (hit : accepts root h z p) : isFault h := by
  induction p with
  | named k i f =>
    cases k with
    | expected => contradiction
    | fault => simp [accepts] at hit; rw [hit.1]; rfl
  | faults => exact hit
  | alt a b ia ib =>
    simp [provesFault] at cert
    simp [accepts] at hit
    exact hit.elim (ia cert.1) (ib cert.2)
  | _ => contradiction

-- A guard covering the only syntactic fallback can preserve failure.
def declines : Step Nat Nat Nat :=
  row (pureRun (some ())) (fun _ => ([1],.ret false)) (fun _ => pureRun 0)
#guard select [declines] (propagate (.inl 7)) == ([1],.raised 7)
#guard !provesFault (trap)
#guard provesFault (Test.alt .faults (.named .fault 7 (fun _ : Unit => true)))
end Soundness
