import EffectInference.Profiles
namespace Dep.Ties.Replacement
open Dep Dep.Review Dep.Ties
variable {n m : Nat}

-- `under p q`: p can be used wherever q can (accepts at least as much, and does
-- no more on what q accepts). At any one fixed profile a better receiver still
-- fits and never has a louder answer.
theorem fixedIsSafe (s : Site n m) (p q : Port m) (u : under p q) (x : Env n)
    (h : fitsSite s q x) : fitsSite s p x ∧ (measure s p x → measure s q x) := by
  have le : measure s p x → measure s q x := fun a => u.2 _ h.1 a
  exact ⟨⟨fun i a => u.1 i (h.1 i a),fun a => h.2 (le a)⟩,le⟩
end Dep.Ties.Replacement
