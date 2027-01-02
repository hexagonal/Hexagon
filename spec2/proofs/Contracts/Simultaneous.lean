import Contracts.Replacement
namespace Dep.Knot
open Dep.Review Dep.Ties Dep.Ties.Replacement
variable {n m : Nat}
-- At a single definition-wide assignment the result extends to an
-- arbitrary additive output and simultaneous substitutions.
theorem stableCall {l : Nat} (a : Env n) (sites : Fin l → Site n m)
    (new old : Fin l → Port m) (q : Code l)
    (u : ∀ j, under (new j) (old j))
    (ok : ∀ j, fitsSite (sites j) (old j) a) :
    (∀ j, fitsSite (sites j) (new j) a) ∧
    (q.run (fun j => measure (sites j) (new j) a) →
      q.run (fun j => measure (sites j) (old j) a)) := by
  have each := fun j => fixedIsSafe _ _ _ (u j) a (ok j)
  exact ⟨fun j => (each j).1,monotone _ (codeAdd q) _ _ (fun j => (each j).2)⟩
end Dep.Knot
