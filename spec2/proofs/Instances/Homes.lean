import Sums.Recursive.Visibility
namespace ConstraintStudy
namespace Homes
open Visibility
-- Graph edges go from importing module to imported module.
-- Identity, head expansion and access checks are prior inputs. Reachability
-- overapproximates the modules able to spell two declarations.
def Ordered (g : Graph) :=
  ∀ x y, Path g x y → Path g y x → x = y
def Candidate (g : Graph) (c t h : Nat) :=
  (h = c ∨ h = t) ∧ Path g h c ∧ Path g h t

theorem comparable (g : Graph) (c t : Nat) :
    (∃ h, Candidate g c t h) ↔ Path g c t ∨ Path g t c := by
  constructor
  · rintro ⟨h, (rfl | rfl), hc, ht⟩
    · exact .inl ht
    · exact .inr hc
  · rintro (p|p)
    · exact ⟨c,.inl rfl,.here,p⟩
    · exact ⟨t,.inr rfl,p,.here⟩

theorem reaches {g : Graph} {c t h client : Nat}
    (a : Candidate g c t h) (p : Path g client c) (q : Path g client t) :
    Path g client h := by
  rcases a.1 with rfl | rfl
  · exact p
  · exact q

theorem unique {g : Graph} (o : Ordered g) {c t h k : Nat}
    (a : Candidate g c t h) (b : Candidate g c t k) : h = k :=
  o h k (reaches b a.2.1 a.2.2) (reaches a b.2.1 b.2.2)

theorem exactCondition (g : Graph) :
    Ordered g ↔ ∀ c t h k, Candidate g c t h → Candidate g c t k → h = k := by
  constructor
  · intro o _ _ _ _ a b
    exact unique o a b
  · intro u c t p q
    exact u c t c t ⟨.inl rfl,.here,p⟩ ⟨.inr rfl,q,.here⟩

theorem extend {g f : Graph} (sub : g ⊆ f) {c t h : Nat}
    (a : Candidate g c t h) : Candidate f c t h := by
  have lift (x : Nat) (p : Path g h x) : Path f h x := by
    induction p with
    | here => exact .here
    | step _ e ih => exact .step ih (sub e)
  exact ⟨a.1,lift _ a.2.1,lift _ a.2.2⟩

-- Independently compiled fragments, same resolved pair, compatible union.
theorem link {g f u : Graph} (og : g ⊆ u) (of' : f ⊆ u) (o : Ordered u)
    {c t h k : Nat} (a : Candidate g c t h) (b : Candidate f c t k) :
    h = k := unique o (extend og a) (extend of' b)

-- Within a home enforce uniqueness separately for all provider origins.
theorem global {g : Graph} (o : Ordered g) {c t : Nat} {D : Type}
    (home : D → Nat) (legal : ∀ d, Candidate g c t (home d))
    (checked : ∀ d e, home d = home e → d = e) (x y : D) : x = y :=
  checked x y (unique o (legal x) (legal y))

def fork : Graph := [(2,0),(2,1),(3,0),(3,1)]
theorem noThirdHome :
    Ordered fork ∧ (∃ h k, h ≠ k ∧ Path fork h 0 ∧ Path fork h 1 ∧
      Path fork k 0 ∧ Path fork k 1) ∧ ¬ ∃ h, Candidate fork 0 1 h := by
  have down (x y : Nat) (p : Path fork x y) : y ≤ x := by
    induction p with
    | here => exact Nat.le_refl _
    | @step a b _ e ih =>
      have h : b < a := by
        simp [fork] at e
        rcases e with h|h|h|h <;> omega
      omega
  refine ⟨fun x y p q => Nat.le_antisymm (down y x q) (down x y p),
    ⟨2,3,by decide,.step .here (by decide),.step .here (by decide),
     .step .here (by decide),.step .here (by decide)⟩, ?_⟩
  rw [comparable]
  rintro (p|p)
  · exact (by decide : ¬ 1 ≤ 0) (down _ _ p)
  · cases p with
    | step h e =>
      have := down _ _ h
      simp [fork] at e
      omega
end Homes
end ConstraintStudy
