import Sums.Recursive.Worker
namespace Contracts
open Worker RecStudy

-- All slots and written obligations, scoped to their own operation.
structure Group where
  body : Nat → List Recipe
  owns : Nat → Nat → Prop
  slots : List Recipe
  well : ∀ e, ∀ r ∈ body e, within owns (owns e) r
  unique : ∀ e e' k, owns e k → owns e' k → e = e'
  listed : ∀ e, ∀ r ∈ body e, r ∈ slots
  only : ∀ r ∈ slots, ∃ e, r ∈ body e

variable (g : Group)
def Safe (e : Nat) (give : Nat → Prop) :=
  ∀ r ∈ g.body e, ¬ Stuck g.body (.top give) r

-- A failure when only one requirement is missing persists if others
-- are also missing. Lift failure down an arbitrary call stack.
inductive Less : Env → Env → Prop where
  | top {s t : Nat → Prop} : (∀ i, s i → t i) → Less (.top s) (.top t)
  | frame {s t a} : Less s t → Less (.frame a s) (.frame a t)

theorem lessStuck {s t r} (bad : Stuck g.body t r) (f : Less s t) :
    Stuck g.body s r := by
  induction bad generalizing s with
  | top h => cases f with | top sub => exact .top (fun p => h (sub _ p))
  | absent h => cases f; exact .absent h
  | look h _ ih => cases f with | frame a => exact .look h (ih a)
  | left _ ih => exact .left (ih f)
  | right _ ih => exact .right (ih f)
  | call m _ ih => exact .call m (ih (.frame f))

theorem interface (e : Nat) (give : Nat → Prop) :
    Safe g e give ↔ ∀ k, g.owns e k → published g.slots k → give k := by
  constructor
  · intro safe k own pub
    obtain ⟨j,oj,r,m,bad⟩ :=
      Worker.exact g.body g.owns g.unique g.slots g.only g.well k pub
    cases g.unique _ _ _ own oj
    apply Classical.byContradiction
    intro missing
    apply safe r m
    exact lessStuck g bad (.top (fun i gi eq => missing (eq ▸ gi)))
  · intro supplied r m bad
    have met := metBy g.body g.slots g.listed
    exact neverStuck g.body g.owns g.well met bad (g.owns e)
      supplied (g.well e r m) (met e r m)

-- Treat a written obligation as an extra static key at that entry.
-- Such obligations are checked even when no body slot consults them.
theorem declared {e k : Nat} (m : Recipe.key k ∈ g.body e) :
    published g.slots k :=
  metBy g.body g.slots g.listed e _ m

theorem sealed (e : Nat) (written : Nat → Prop)
    (seed : ∀ k, g.owns e k → written k → Recipe.key k ∈ g.body e) :
    Safe g e written ↔ ∀ k, g.owns e k → (published g.slots k ↔ written k) := by
  rw [interface]
  exact ⟨fun h k own => ⟨h k own, fun w => declared g (seed _ own w)⟩,
         fun h k own => (h k own).mp⟩

-- A compiler may omit a parameter altogether at other entry points.
theorem ownOnly (e : Nat) :
    Safe g e (fun k => g.owns e k ∧ published g.slots k) :=
  (interface g e _).mpr fun _ o h => ⟨o,h⟩

-- In this example the wrapper's key 1 is needed exactly when Mark's
-- key 0 is made part of its contract.
def receipt := one 0 (Slot.residual 1)
#guard !live (receipt :: phantom) 1
#guard live (receipt :: Slot.residual 0 :: phantom) 1
#guard live (receipt :: Slot.residual 0 :: phantom) 0
#guard !live (receipt :: Slot.residual 0 :: phantom) 2
end Contracts
