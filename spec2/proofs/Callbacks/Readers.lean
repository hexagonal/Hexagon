import Callbacks.Chains
namespace CallStudy
namespace Readers
open Spine Construction
-- One open numeric position of a local call. Each source retains its own
-- conversion mode, including any contributions from a fresh callback.
-- Readers consume scalars. Already established states are checked separately.
abbrev Reads := List T
def safe (rs : Reads) (t : T) := ∀ r ∈ rs, fits false t r
instance (rs t) : Decidable (safe rs t) := by unfold safe; infer_instance

def localType (ps : Parts) (rs : Reads) (d : Option T) : Option T := do
  let t ← finish ps d
  if safe rs t then some t else none

theorem success (ps rs d t) :
    localType ps rs d = some t ↔ finish ps d = some t ∧ safe rs t := by
  simp only [localType,bind,Option.bind_eq_some_iff]
  constructor
  · rintro ⟨u,h,g⟩
    split at g <;> simp_all
  · rintro ⟨h,g⟩
    exact ⟨_,h,ite_eq_left g⟩

theorem down (rs t u) (h : safe rs u) (le : t ≤ u) : safe rs t :=
  fun r m => Friendly.trans (show fits false t u from ⟨le,by simp⟩) (h r m)

-- When an established contribution exists, choosing from the local group
-- once is complete for its directed reader and supplier requirements.
theorem complete (ps rs) (ne : ps ≠ []) :
    (∃ u, accepts ps u ∧ safe rs u) ↔
    ∃ t, localType ps rs none = some t ∧
      ∀ u, accepts ps u → safe rs u → t ≤ u := by
  constructor
  · rintro ⟨u,h,k⟩
    obtain ⟨t,q,le⟩ := Chains.minimum ps u h ne
    exact ⟨t,(success ..).mpr ⟨q,down rs t u k le⟩,fun _ a _ => witness q a⟩
  · rintro ⟨t,b,_⟩
    have ⟨f,r⟩ := (success ..).mp b
    exact ⟨t,((Boundary.supplied ..).mp f).1,r⟩

theorem direct (ps rs u t) :
    localType ps rs (some u) = some t ↔ t = u ∧ accepts ps u ∧ safe rs u := by
  rw [success,Construction.exact]
  simp only [chosen]; grind

theorem permute (ps qs : Parts) (rs ss : Reads) (d)
    (hp : ∀ p, p ∈ ps ↔ p ∈ qs) (hr : ∀ r, r ∈ rs ↔ r ∈ ss) :
    localType ps rs d = localType qs ss d := by
  apply Option.ext
  intro t
  simp only [success,Construction.order hp,safe,hr]

-- An outer peer can use the result. It cannot choose the body input.
def peer (stored : Bool) (ps : Parts) (rs : Reads) (u : T) : Option T := do
  let t ← localType ps rs none
  joinAt stored t u

-- Compare a direct request to a peer requiring the same final type.
theorem separate (s ps rs t u) (h : localType ps rs none = some t) :
    (peer s ps rs u = some u ↔ fits s t u) ∧
    (localType ps rs (some u) = some u ↔ accepts ps u ∧ safe rs u) := by
  constructor
  · simp only [peer,h,bind,Option.bind_some,joinOk,Spine.least]
    exact ⟨fun q => q.1,fun f => ⟨f,Friendly.refl ..,fun _ _ a => a⟩⟩
  · simp [direct]

-- Full classification when u is at least the local result. A successful
-- late conversion can lose to a reader or a stored input. A direct request
-- only loses to the one unavailable storage view.
theorem contrast (s ps rs t u) (h : localType ps rs none = some t) (le : t ≤ u) :
    (peer s ps rs u = some u ∧ localType ps rs (some u) ≠ some u ↔
      fits s t u ∧ (¬ safe rs u ∨ ((true,2) ∈ ps ∧ u = 3))) ∧
    (localType ps rs (some u) = some u ∧ peer s ps rs u ≠ some u ↔
      accepts ps u ∧ safe rs u ∧ s = true ∧ t = 2 ∧ u = 3) := by
  obtain ⟨a,b⟩ := separate s ps rs t u h
  have f : ¬ accepts ps u ↔ (true,2) ∈ ps ∧ u = 3 := by
    have low := ((Boundary.supplied ..).mp ((success ..).mp h).1).1
    constructor
    · intro bad
      apply Classical.byContradiction
      intro no
      apply bad
      intro p m
      refine ⟨Nat.le_trans (low p m).1 le,fun st two three => ?_⟩
      exact no ⟨(show p = (true,2) from Prod.ext st (Fin.ext two)) ▸ m, Fin.ext three⟩
    · rintro ⟨m,rfl⟩ ok
      exact (ok _ m).2 rfl rfl rfl
  have g : ¬ fits s t u ↔ s = true ∧ t = 2 ∧ u = 3 := by
    exact (by decide : ∀ (a : Bool) (x y : T), x ≤ y →
      (¬ fits a x y ↔ a = true ∧ x = 2 ∧ y = 3)) s t u le
  simp only [ne_eq,a,b,g]
  grind

end Readers
end CallStudy
