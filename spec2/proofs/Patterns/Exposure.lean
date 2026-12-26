import Patterns.Reconstruction
namespace Views

-- A private field may be recovered by combining two public observations
-- even if neither observation suffices in isolation.
theorem combined_observations :
    (¬ ∃ f : Int → Int, ∀ i : Bill, f i.1 = i.2) ∧
    (¬ ∃ g : Int → Int, ∀ i : Bill, g (balance i) = i.2) ∧
    (∀ i : Bill, i.1 - balance i = i.2) := by
  refine ⟨?_, ?_, ?_⟩
  · rintro ⟨f,h⟩
    have a : f 100 = 30 := h (100,30)
    have b : f 100 = 40 := h (100,40)
    omega
  · rintro ⟨g,h⟩
    have a : g 70 = 30 := h (100,30)
    have b : g 70 = 40 := h (110,40)
    omega
  · intro i
    unfold balance
    omega

end Views
