import Sums.Recursive.Contracts
import Sums.Recursive.Visibility

namespace Providers
open Worker RecStudy Visibility
-- Call the selected provider itself. Only follow its actual arguments
-- when its published contract requires them. Other mandatory same-type
-- prerequisites can be represented by unconditional calls.
mutual
def uses (p : Nat → Prop) (j : Nat) : Recipe → Prop
  | .key _ | .constant => False
  | .fields l r => uses p j l ∨ uses p j r
  | .call e a => e = j ∨ needs p j a
def needs (p : Nat → Prop) (j : Nat) : Supply → Prop
  | .nil => False
  | .cons k r a => (p k ∧ uses p j r) ∨ needs p j a
end

variable {p q : Nat → Prop}
mutual
theorem more (sub : ∀ k, p k → q k) (j : Nat) : ∀ r, uses p j r → uses q j r
  | .key _, h | .constant, h => False.elim h
  | .fields l r, h => Or.imp (more sub j l) (more sub j r) h
  | .call _ a, h => Or.imp id (moreArgs sub j a) h
theorem moreArgs (sub : ∀ k, p k → q k) (j : Nat) : ∀ a, needs p j a → needs q j a
  | .nil, h => False.elim h
  | .cons k r a, h => Or.imp (fun t => ⟨sub k t.1,more sub j r t.2⟩) (moreArgs sub j a) h
end

open Contracts
def selects (g : Group) (edges : Graph) :=
  ∀ i j, (i,j) ∈ edges ↔ ∃ r ∈ g.body i, uses (published g.slots) j r

theorem fewer {g h : Group} (cut : ∀ i r, r ∈ h.body i → r ∈ g.body i)
    (k : Nat) (m : published h.slots k) : published g.slots k := by
  apply (leastInterface _ _).mp m
  intro s hs
  obtain ⟨r,hr,rfl⟩ := List.mem_map.mp hs
  obtain ⟨i,mem⟩ := h.only r hr
  exact metBy g.body g.slots g.listed i r (cut _ _ mem)

-- Deleting slots cannot delay a surviving operation, including when
-- demand through a nested, now-unused parameter disappears.
theorem removal {g h : Group} {a b : Graph}
    (ga : selects g a) (hb : selects h b)
    (cut : ∀ i r, r ∈ h.body i → r ∈ g.body i)
    (line : Nat → Nat) (e : Nat) :
    date b line e ≤ date a line e := by
  apply noDelay _ line e
  rintro ⟨i,j⟩ m
  obtain ⟨r,mem,dep⟩ := (hb i j).mp m
  exact (ga i j).mpr ⟨r,cut i r mem,more (fewer cut) j r dep⟩

-- Receipt requests Mark(User). Mark is required even with no demands.
def sample := Recipe.call 1 (.cons 0 (.call 2 .nil) .nil)
theorem markNeeded (p : Nat → Prop) : uses p 1 sample := Or.inl rfl
theorem userIfNeeded (p : Nat → Prop) : uses p 2 sample ↔ p 0 := by
  simp [uses,needs,sample]
end Providers
