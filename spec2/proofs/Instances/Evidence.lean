import Instances.Homes
namespace ConstraintStudy
namespace HomeEvidence
open Homes Visibility
-- A module can reach the two declarations without having public spellings.
-- The root may come from a signature. A step follows a premise, including
-- a base, on an already reachable head. Identities have been resolved.
inductive Demand (g : Graph) (client : Nat) : Nat → Nat → Prop where
  | root {c t} : Path g client c → Path g client t → Demand g client c t
  | premise {c t h k a} : Demand g client c t → Candidate g c t h →
      Path g h k → Path g client a → Demand g client k a

theorem trans {g : Graph} {x y z : Nat} (p : Path g x y) (q : Path g y z) :
    Path g x z := by
  induction q with
  | here => exact p
  | step _ e ih => exact .step ih e

theorem both {g : Graph} {m c t : Nat} (d : Demand g m c t) :
    Path g m c ∧ Path g m t := by
  induction d with
  | root a b => exact ⟨a,b⟩
  | premise _ h k a ih => exact ⟨trans (reaches h ih.1 ih.2) k, a⟩

theorem provider {g : Graph} {m c t h : Nat} (d : Demand g m c t)
    (a : Candidate g c t h) : Path g m h :=
  reaches a (both d).1 (both d).2

-- A fixed client resolves a list of logical operations already indexed for
-- the receiver and spelling. Each records its declaring module and export
-- bit. Use the same filter ahead of collision counting on all routes.
structure Op where
  home : Nat
  published : Bool
  identity : Nat

def accessible (m : Nat) (o : Op) := o.published || o.home == m

theorem invisible (m : Nat) (prefixOps suffixOps additions : List Op)
    (h : ∀ o ∈ additions, o.published = false ∧ o.home ≠ m) :
    (prefixOps ++ additions ++ suffixOps).filter (accessible m) =
    (prefixOps ++ suffixOps).filter (accessible m) := by
  have remove : additions.filter (accessible m) = [] := by
    induction additions with
    | nil => rfl
    | cons a l ih =>
      obtain ⟨hp,hm⟩ := h a (by simp)
      have tail := ih (fun o mem => h o (List.mem_cons_of_mem a mem))
      have no : accessible m a = false := by simp [accessible,hp,hm]
      simp [List.filter,no,tail]
  simp only [List.filter_append,remove,List.append_nil]
end HomeEvidence
end ConstraintStudy
