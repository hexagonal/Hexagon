import EffectInference.Stability
import Contracts.Domain
namespace Resolution
open Singles
variable {n : Nat}

-- A monotone disjunction may contain a constant, even with no inputs.
-- For a true condition there is a constant or a single active witness.
theorem witness (f : Env n → Bool) (h : Dep.Additive f) (x : Env n) (v : f x) :
    f Dep.zero ∨ ∃ i, x i ∧ f (one i) := by
  rw [← Dep.reconstruct _ h] at v
  rcases (Dep.run_iff _ _).mp v with c | ⟨i,t,a⟩
  · exact .inl c
  · right
    refine ⟨i,a,?_⟩
    have eq : one i = Dep.single i := by
      funext j
      apply Bool.eq_iff_iff.mpr
      simp only [one,Dep.single,decide_eq_true_eq,beq_iff_eq]
      exact eq_comm
    rw [eq]
    simp [Dep.encode] at t
    exact t.2

-- The singleton test is complete for arbitrary
-- monotone right sides, provided every left side is additive.
theorem completeA (s : List (Inc n)) (add : ∀ e ∈ s, Dep.Additive e.l)
    (existsValid : ∃ y, Valid s y) : Widest s (run s n) := by
  apply greatest
  intro e mem l
  rcases witness _ (add e mem) _ l with c | ⟨i,on,hit⟩
  · obtain ⟨y,v⟩ := existsValid
    exact e.mr _ _ (above s n y v) (v e mem (e.ml _ y (by simp [le,Dep.zero]) c))
  · have stay : next s (run s n) i = true := by rw [stable]; exact on
    simp only [next,bad,Bool.and_eq_true,Bool.not_eq_true',List.any_eq_false] at stay
    cases a : e.r (run s n)
    · exact False.elim (stay.2 e mem ⟨a,hit⟩)
    · rfl
end Resolution
