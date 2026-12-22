import Records.Boundary

namespace Hiding
open Boundary

-- First resolve equations, sharing and aliases. The only remaining
-- obligations on eliminated binders in this model are exclusions.
def retained (keep : Nat → Bool) (need : List Label) :=
  need.filter fun k => keep k.1

theorem project (keep : Nat → Bool) (need : List Label) (e : Env) :
    (∃ d : Env, (∀ r, keep r = true → d r = e r) ∧ lacks d need) ↔
      lacks e (retained keep need) := by
  constructor
  · rintro ⟨d, same, ok⟩ k h
    obtain ⟨mem, live⟩ := List.mem_filter.mp h
    unfold absent
    rw [← same _ live]
    exact ok k mem
  · intro ok
    refine ⟨fun r => if keep r then e r else fun _ => none, ?_, ?_⟩
    · intro r h
      simp [h]
    · intro k hk
      unfold absent
      by_cases h : keep k.1 = true
      · simp only [h, ite_true]
        exact ok k (List.mem_filter.mpr ⟨hk,h⟩)
      · simp [h]

-- 'face' covers all public type occurrences, including constraint subjects.
-- 'keep' must include every binder those occurrences and constraints mention.
-- 'valid' can impose any further requirements on the public instantiation.
theorem exportRule (keep : Nat → Bool) (face : Face) (need : List Label)
    (valid : Env → Prop) (e : Env) :
    (valid e ∧ fits e face ∧
      ∃ d : Env, (∀ r, keep r = true → d r = e r) ∧ lacks d need) ↔
    (valid e ∧ fits e face ∧ lacks e (residual face (retained keep need))) := by
  rw [project, exactExport face (retained keep need)]

end Hiding

namespace Hiding
open Boundary

-- One shared remainder (0) and one added field (7). The body has already
-- contributed its exclusion. Only the public constraint mentions the field.
def inputs : Face := .both (.row 0 []) (.row 0 [])
def qualified : Face := .both inputs (.row 0 [7])

theorem beforeSimplification : residual qualified [(0,7)] = [] := by decide
theorem afterSimplification : residual inputs [(0,7)] = [(0,7)] := by decide

-- With no written exclusion the simplified face would accept a duplicate.
theorem duplicate :
    fits (witness (0,7)) inputs ∧ ¬ fits (witness (0,7)) qualified := by
  rw [wholeFace, wholeFace, test, test]
  decide
end Hiding
