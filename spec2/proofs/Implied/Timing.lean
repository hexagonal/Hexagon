import Implied.ContextsExamples
import Calls.Inheritance
namespace ConstraintStudy
namespace ContextTiming
open CT CT.T Contexts Contexts.Event ContextCases CallStudy.Inheritance

-- At an open scalar only a predicate actually on the scalar informs
-- this minimum. The fragment assumes six illustrative capabilities.
def book : Public 6 := ⟨[(3,4),(4,5)],5,4⟩
def scalar (es : List Event) : Face 6 :=
  es.filterMap (fun e => match e with
    | need (v 1) c => if h : c < 6 then some ⟨c,h⟩ else none
    | _ => none)
def floorOf (es : List Event) := rank book (scalar es)

-- One existing scalar source, no independent destination. Order is
-- Nat, Int, Dec, Rat. This is not the stored-wrapper relation.
def pick (n : Nat) (es : List Event) := max n (floorOf es)
theorem least (n : Nat) (es : List Event) (m : Nat) :
    pick n es ≤ m ↔ n ≤ m ∧ arithmetic book (scalar es) m := by
  unfold pick floorOf; rw [←exactRank]; omega

-- Hold the decision fixed. Newly exposed conditions are checks.
theorem unchanged (n : Nat) (early late : List Event)
    (mono : floorOf early ≤ floorOf late) :
    arithmetic book (scalar late) (pick n early) ↔ pick n early = pick n late := by
  rw [←exactRank]
  change floorOf late ≤ _ ↔ _
  unfold pick; omega

def openTag := goals w (ap (v 0) (v 1)) 2
def arrow : Sub := fun i => if i = 0 then con 5 else v i
def input (h : Nat) : Sub := fun i => if i = 1 then con h else v i

theorem sameDeadline (gs : Goals) (σ ρ : Sub) (n : Nat) :
    pick n ((atUse w σ gs).flatMap (resume w ρ)) =
      pick n (atUse w (run w.fam ρ ∘ σ) gs) := by rw [forwarding]

theorem examples :
    pick 0 (atUse w v openTag) = 0 ∧
    pick 0 (atUse w arrow openTag) = 3 ∧
    pick 0 (saved (item (vec (v 1))) 3) = 3 ∧
    pick 0 (saved (item (v 0)) 3) = 0 := by decide

theorem late : ¬ arithmetic book (scalar (atUse w arrow openTag))
    (pick 0 (atUse w v openTag)) := by
  rw [←exactRank]; decide
theorem atFinish :
    ((atUse w arrow openTag).flatMap (resume w (input 7))).all check = true ∧
    ((atUse w arrow openTag).flatMap (resume w (input 8))).all check = false := by
  exact ⟨rfl,rfl⟩

-- Override only for this example. Show(Envelope(a)) needs Label(a).
-- Label can inspect the type even when there is no a.
def env : World := {w with table := fun h c =>
  if h = 9 ∧ c = 0 then some (require 50 0 6) else table h c}
def outer (head : T) := atUse env v (goals env (ap head (v 1)) 0)
def localRule : Event → Bool
  | need (v 1) 0 => true
  | use .. => true
  | _ => false
theorem uncovered :
    (outer (con 0)).all localRule = true ∧
    (outer (con 9)).all localRule = false ∧
    outer (v 0) = [need (ap (v 0) (v 1)) 0] := ⟨rfl,rfl,rfl⟩

-- Replacing the unknown constructor by an assumption that Show always
-- consumes a value of the *element* type would accept both instances.
theorem noBlindTest : ¬ ∃ b, ∀ h : Nat, (h = 0 ∨ h = 9) →
    (outer (con h)).all localRule = b := by
  rintro ⟨b,h⟩
  have a : true = b := h 0 (Or.inl rfl)
  have z : false = b := h 9 (Or.inr rfl)
  grind
end ContextTiming
end ConstraintStudy
