import Calls.Paths
namespace CallStudy
namespace Inheritance

-- Per subject, after instantiation and ordinary equations. Each edge
-- leads from a constraint to a declared base on that same subject.
structure Public (m : Nat) where
  bases : Paths.E m
  signed : Fin m
  frac : Fin m

variable {m : Nat} (p : Public m)
abbrev Face (m : Nat) := List (Fin m)
def closed (P : Fin m → Prop) :=
  ∀ a b, (a,b) ∈ p.bases → P a → P b
def contains (s : Face m) (P : Fin m → Prop) := ∀ a ∈ s, P a
def entails (s : Face m) (b : Fin m) :=
  ∀ P, closed p P → contains s P → P b
def has (s : Face m) (b : Fin m) : Bool := s.any fun a => Paths.path p.bases a b

-- Universal semantics against every interpretation respecting the declarations.
-- A particular set of available instances cannot create a new implication.
theorem exactHas (s : Face m) (b : Fin m) :
    has p s b = true ↔ entails p s b := by
  simp only [has,List.any_eq_true]
  constructor
  · rintro ⟨a,inS,h⟩ P cls roots
    exact Paths.induct h P (roots _ inS) cls
  · intro h
    apply h (fun c => ∃ a ∈ s, Paths.path p.bases a c)
    · rintro _ _ e ⟨a,u,v⟩
      exact ⟨a,u,Paths.step v e⟩
    · exact fun a u => ⟨a,u,Paths.start ..⟩

def rank (s : Face m) : Nat :=
  if has p s p.frac then 3 else if has p s p.signed then 1 else 0

-- The designated predicates are the public signed and exact fractional
-- requirements. Their built-in interpretations are inputs to the model.
def arithmetic (s : Face m) (k : Nat) :=
  (entails p s p.signed → 1 ≤ k) ∧ (entails p s p.frac → 3 ≤ k)
theorem exactRank (s : Face m) (k : Nat) :
    rank p s ≤ k ↔ arithmetic p s k := by
  simp only [rank,arithmetic,← exactHas]
  split <;> grind
theorem rankView (s : Face m) (k : Nat) (stored : Bool) :
    Friendly.view stored (rank p s) k ↔ arithmetic p s k := by
  rw [← exactRank]
  have ne : rank p s ≠ 2 := by unfold rank; split <;> grind
  simp [Friendly.view,ne]
theorem monotone {s t : Face m} (h : ∀ a ∈ s, entails p t a) :
    rank p s ≤ rank p t := by
  have imp (b : Fin m) (e : entails p s b) : entails p t b :=
    fun P cl r => e P cl (fun a v => h a v P cl r)
  have a := (exactRank p t _).mp (Nat.le_refl _)
  exact (exactRank p s _).mpr ⟨fun e => a.1 (imp _ e),fun e => a.2 (imp _ e)⟩

theorem merge (s t : Face m) :
    rank p (s ++ t) = max (rank p s) (rank p t) := by
  simp only [rank,has,List.any_append]
  grind
theorem order (s t : Face m) (e : ∀ a, a ∈ s ↔ a ∈ t) :
    rank p s = rank p t := by
  have h (b : Fin m) : has p s b = has p t b := by
    apply Bool.eq_iff_iff.mpr
    simp only [has,List.any_eq_true,e]
  simp [rank,h]

-- A forwarder can retain a minimal basis or publish redundant bases.
-- This equivalence includes its *whole* public obligation.
def same (s t : Face m) := ∀ P, closed p P → (contains s P ↔ contains t P)
theorem sameRank {s t : Face m} (h : same p s t) : rank p s = rank p t := by
  apply Nat.le_antisymm
  · exact monotone p fun a v P cl r => (h P cl).mpr r a v
  · exact monotone p fun a v P cl r => (h P cl).mp r a v
theorem inlineBase (s : Face m) (b : Fin m) (u : entails p s b) :
    same p (b::s) s := by
  intro P cl
  constructor
  · exact fun e a v => e a (by simp [v])
  · intro e a v
    rcases List.mem_cons.mp v with rfl|h
    · exact u P cl e
    · exact e _ h
theorem reorderBase (q : Public m) (h : ∀ e, e ∈ p.bases ↔ e ∈ q.bases)
    (a : p.signed = q.signed) (b : p.frac = q.frac) (s : Face m) :
    rank p s = rank q s := by
  simp only [rank,has,Paths.equivalent h,a,b]
  rfl
end Inheritance
end CallStudy
