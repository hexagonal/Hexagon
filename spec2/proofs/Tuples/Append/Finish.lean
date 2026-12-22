import Foundations.Sharing

namespace Authority.Finish
open Visible Shape Authority.Append

theorem missing (us : List Use) (h : findResult us = none) :
    ∀ u ∈ us, ∀ xs last, u.result ≠ pack (xs ++ [last]) := by
  induction us with
  | nil => simp
  | cons v vs ih =>
    rw [findResult] at h
    split at h
    · contradiction
    next impossible =>
      intro u m xs last eq
      rcases List.mem_cons.mp m with e|m
      · subst u
        have hx := (spineExact ..).mpr eq
        cases xs with
        | nil => exact impossible _ _ hx
        | cons a t => exact impossible _ _ hx
      · exact ih h u m xs last eq

theorem complete (t : Shape) (us : List Use) :
    choose t us = none ↔ ¬ ∃ xs, Anchor t us xs := by
  constructor
  · rintro absent ⟨xs,a⟩
    simp [choose] at absent
    cases a with
    | input e => rw [(spineExact ..).mpr e] at absent; simp at absent
    | result u l mem e => exact missing _ absent.2 u mem xs l e
  · intro h
    cases e : choose t us with
    | none => rfl
    | some xs => exact False.elim (h ⟨xs,chooses _ _ _ e⟩)

-- Ordinary equations can reveal a tuple input or result. No body has to
-- be revisited. Act on the stored obligation after solving those equations.
def applyUse (σ : Sub) (u : Use) : Use := ⟨act σ u.payload, act σ u.result⟩

theorem restore (m : Sharing.MGU ps σ) (h : solves ρ ps) (t : Shape) (us : List Use) :
    meaning ρ (act σ t) (us.map (applyUse σ)) ↔ meaning ρ t us := by
  simp [meaning,matchUse,applyUse,Sharing.fixed m h]
end Authority.Finish
