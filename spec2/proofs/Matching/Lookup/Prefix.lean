import Matching.Lookup.Equality
namespace Prefix
open Visible Shape Strict Must

def frame (ws : List Shape) (a : Shape) := ws.foldr app a
def Fit (d b : Bool) (x y : Shape) := x = y ∨ Proper d b x y

theorem one (w : wraps f) : Fit d b x (app f y) ↔ ∃ z, x = app f z ∧ Fit d true z y := by
  constructor
  · rintro (rfl|h)
    · exact ⟨_,rfl,Or.inl rfl⟩
    · cases h with | lift _ p => exact ⟨_,rfl,Or.inr p⟩
  · rintro ⟨_,rfl,rfl|h⟩
    · exact Or.inl rfl
    · exact Or.inr (.lift w h)

theorem peel (ok : ∀ f ∈ ws, wraps f) :
    Fit d b x (frame ws y) ↔
    ∃ z, x = frame ws z ∧ Fit d (b || !ws.isEmpty) z y := by
  induction ws generalizing b x with
  | nil => simp [frame]
  | cons f ws ih =>
    have front (a) : frame (f::ws) a = app f (frame ws a) := rfl
    have tail : ∀ g ∈ ws, wraps g := fun g m => ok g (List.mem_cons_of_mem _ m)
    simp only [front,one (ok f List.mem_cons_self),ih tail, List.isEmpty_cons,
      Bool.not_false,Bool.or_true,Bool.true_or]
    grind

theorem flip : Fit d b x y ↔ Fit (!d) b y x := by
  constructor
  · exact fun h => h.imp Eq.symm reverse
  · exact fun h => h.imp Eq.symm (fun p => by simpa using reverse p)

-- A fresh type for the leaf suffices. Retain the original edge to
-- avoid accidentally promoting a scalar conversion inside a wrapper.
theorem expand (ok : ∀ f ∈ ws, wraps f) :
    Fit d b x (frame ws y) ↔ ∃ z, x = frame ws z ∧ Fit d b x (frame ws y) := by
  exact ⟨fun h => let ⟨z,e,_⟩ := (peel ok).mp h; ⟨z,e,h⟩,fun ⟨_,_,h⟩ => h⟩
end Prefix
