import Std
namespace ConstraintStudy
namespace CycleStudy
-- A default at any vertex delegates on positive inputs. Both programs
-- consult precisely the same sibling. Only the next argument differs.
variable {M : Type}
inductive Returns (next : M → M) (step : Nat → Nat) : M → Nat → M → Prop
  | stop (m) : Returns next step m 0 m
  | call {m n r} : Returns next step (next m) (step n) r →
      Returns next step m (n+1) r

def iterate (next : M → M) (m : M) : Nat → M
  | 0 => m
  | n+1 => iterate next (next m) n

theorem terminating (next : M → M) (m : M) (n : Nat) :
    Returns next id m n (iterate next m n) := by
  induction n generalizing m with
  | zero => exact .stop _
  | succ n ih => exact .call (ih _)

theorem onlyZero {next : M → M} {m : M} {n : Nat} {r : M}
    (h : Returns next Nat.succ m n r) : n = 0 := by
  induction h with
  | stop => rfl
  | call _ ih => contradiction

theorem loops (next : M → M) (m : M) (n : Nat) :
    ¬∃ r, Returns next Nat.succ m (n+1) r := by
  rintro ⟨r,h⟩
  exact Nat.succ_ne_zero _ (onlyZero h)

-- A decision observing only targets and overrides is identical for
-- the two unedited examples. No such predicate characterises termination.
theorem noGraphTest :
    ¬∃ safe : (Bool → Bool) → Prop, ∀ f : Nat → Nat,
      (safe Bool.not ↔ ∀ m n, ∃ r, Returns Bool.not f m n r) := by
  rintro ⟨safe,h⟩
  have ok := (h id).mpr fun m n => ⟨_,terminating _ m n⟩
  exact loops Bool.not true 0 ((h Nat.succ).mp ok true 1)

-- A direct override returning immediately can break the loop.
inductive Edited : Bool → Bool → Prop
  | replacement : Edited false true
  | inherited {v} : Edited false v → Edited true (!v)
theorem overrideWorks : Edited true false := .inherited .replacement
end CycleStudy
end ConstraintStudy
