import Contracts.Fields
namespace Dep.Following
variable {n m : Nat}

-- One effect axis. Instructions for a direct callback parameter. A wide
-- parameter has an independent input column measured on its fixed domain.
-- A written follower uses its local inputs. No unknown use bit is added.
def here (mode : Shape) (maximum : Bool) (y : Env m) : Bool :=
  match mode with
  | .silent => false
  | .follows => anyOn y
  | .constant => maximum

def fitsAt (f : Rule m) (dom : Env m) (mode : Shape) :=
  ∀ y, Slots.le y dom → f y → face mode y

theorem safe (mode : Shape) (f : Rule m) (hf : Additive f)
    (dom y : Env m) (ok : fitsAt f dom mode) (allowed : Slots.le y dom) :
    f y → here mode (f dom) y := by
  cases mode with
  | constant => exact monotone _ hf _ _ allowed
  | silent | follows => exact ok _ allowed

-- For a written follower, every admitted implementation is bounded by
-- the local row, and one such implementation reaches it on all inputs.
theorem optimal (dom : Env m) (bound : Rule m) :
    (∀ f : Rule m, Additive f → fitsAt f dom .follows →
      ∀ y, Slots.le y dom → f y → bound y) ↔
    ∀ y, Slots.le y dom → anyOn y → bound y := by
  constructor
  · intro h; exact h anyOn (codeAdd _) (fun _ _ => id)
  · intro h f _ ok y le act; exact h y le (ok y le act)

theorem composes (mode : Shape) (mx : Rule n) (hm : Additive mx)
    (a : Fin m → Rule n) (ha : ∀ i, Additive (a i)) :
    Additive (fun x => here mode (mx x) (fun i => a i x)) := by
  cases mode with
  | silent => exact fun _ _ => rfl
  | constant => exact hm
  | follows => exact Dep.subst anyOn (codeAdd _) a ha

-- A caller which knows whether the actual runner ignores or forwards
-- could ask to reduce the contract at *both* independent coordinates.
-- No principal additive approximation survives that request.
def actual (uses : Bool) : Rule 1 := fun y => uses && y 0
theorem admitted (uses : Bool) :
    Additive (actual uses) ∧ fitsAt (actual uses) allOn .follows := by
  refine ⟨fun x y => ?_, fun y _ h => (any_iff y).mpr ⟨0, (Bool.and_eq_true _ _).mp h |>.2⟩⟩
  cases uses <;> rfl

def specializeBoth : Rule 2 := fun x => actual (x 0) (fun _ => x 1)
theorem noPrincipal : ¬ ∃ f, Best specializeBoth f := Dep.noBest
theorem contrast :
    here .follows true (zero : Env 1) = false ∧
    here .constant true (zero : Env 1) = true ∧
    here .follows false (allOn : Env 1) = true ∧
    here .constant false (allOn : Env 1) = false := by decide

-- Exact marks are checked at the definition maxima. The two candidate
-- interfaces in the review only work with the bare spelling.
inductive Level | quiet | follow | wide deriving DecidableEq
open Level
def rank : Level → Nat | .quiet => 0 | .follow => 1 | .wide => 2
def invoke : Level → Bool → Bool | .quiet => fun _ => false | .follow => id | .wide => fun _ => true
def OK (mark : Bool) (g : Level) (h : Bool) := invoke g h = mark
def dominates (g : Level) (h : Bool) (g' : Level) (h' : Bool) :=
  rank g' ≤ rank g ∧ (h' → h)

theorem exactMarks :
    OK false .quiet true ∧ OK false .follow false ∧
    ¬ OK true .quiet true ∧ ¬ OK true .follow false := by unfold OK; decide

theorem noWidest :
    ¬ ∃ g h, OK false g h ∧ ∀ a b, OK false a b → dominates g h a b := by
  rintro ⟨g,h,ok,best⟩
  have large := (best .quiet true rfl).2 rfl
  have mid := (best .follow false rfl).1
  cases g <;> simp_all [rank,OK,invoke]

theorem binaryWidest (g : Level) (h : Bool) (binary : g ≠ follow)
    (bare : OK false g h) : dominates .quiet true g h := by
  cases g <;> simp_all [dominates,rank,OK,invoke]

-- With a written follower only the ordinary h permission is open.
theorem writtenWidest (h mark : Bool) : OK mark .follow h ↔ h = mark := Iff.rfl

end Dep.Following
