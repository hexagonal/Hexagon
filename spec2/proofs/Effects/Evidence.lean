import Effects.Paths
namespace Dep.Review
open Table
variable {n k : Nat}

def within (a : Inputs n) : Allowed n := fun i o => ∀ d, o.bit d → a d i
def covers (m : Mark) (o : Obs) :=
  (o.bit .world → m.bits.1) ∧ (o.bit .failure → m.bits.2)

def safeAt (g : Defs n k) (body : Body n k) (a : Inputs n) (m : Mark) :=
  ∀ o, Runs g (within a) body o → covers m o

def sufficient (g : Defs n k) (body : Body n k) (a : Inputs n) (m : Mark) :=
  (!report g body .world (a .world) || m.bits.1) &&
  (!report g body .failure (a .failure) || m.bits.2)

theorem certifiedSafe (g : Defs n k) (body : Body n k) (a : Inputs n) (m : Mark)
    (h : sufficient g body a m) : safeAt g body a m := by
  intro o obs
  have w := sound obs .world (a .world) (fun _ _ ok => ok _)
  have f := sound obs .failure (a .failure) (fun _ _ ok => ok _)
  simp only [sufficient,Bool.and_eq_true,Bool.or_eq_true,Bool.not_eq_true'] at h
  unfold covers; grind

theorem harmlessLog : safeAt noDefs logged off .bare := by
  intro o obs
  have h := Slots.handlerSilent _ (by
    intro i v h d; cases e : v.bit d
    · rfl
    · exact False.elim (Bool.false_ne_true (h d e))) o obs
  simp [covers,h]

theorem runLeak : ¬ safeAt noDefs runner capAll .bare :=
  fun h => Bool.false_ne_true ((h write (.callback (fun _ _ => rfl))).1 rfl)
theorem secondLeak : ¬ safeAt noDefs y right .bare :=
  fun h => Bool.false_ne_true ((h write (.callback (fun _ _ => rfl))).1 rfl)
theorem partialLeak : ¬ safeAt noDefs partialCatch capAll .world :=
  fun h => Bool.false_ne_true ((h raised (.pass (.callback (fun _ _ => rfl)) (by decide))).2 rfl)
theorem recursiveLeak : ¬ safeAt (loop true) entry nilIn .bare := by
  intro h
  have r : Runs (loop true) (within nilIn) entry ⟨[1],.raised⟩ :=
    .recurse (.recurse (.left .primitive))
  exact Bool.false_ne_true ((h _ r).1 rfl)
theorem abstractLeak : ¬ safeAt noDefs yes nilIn .bare :=
  fun h => Bool.false_ne_true ((h _ .primitive).1 rfl)

-- The implementation can have a broader published interface. Require
-- that it actually fits that interface on all inputs (not just this call).
inductive Evidence : Question → Type
  | mark {n k : Nat} (s : Interface n) (a : Inputs n) (m : Mark)
      (g : Defs n k) (p : Body n k)
      (limit : check .read (infer g p) s capAll)
      (truth : Bool) (proof : safeAt g p a m ↔ truth = true) :
      Evidence (.mark s a m)
  | slot {n : Nat} {p s t c} : Evidence (.slot (n := n) p s t c)
def Evidence.answer {q} : Evidence q → String
  | .mark _ _ _ _ _ _ truth _ => if truth then "Safe" else "Can escape"
  | .slot => "Type only"

def good (s : Interface n) (a : Inputs n) (m : Mark) (g : Defs n k) (p : Body n k)
    (ceiling : check .read (infer g p) s capAll) (ok : sufficient g p a m) :
    Evidence (.mark s a m) :=
  .mark s a m g p ceiling true ⟨fun _ => rfl,fun _ => certifiedSafe g p a m ok⟩
def bad (s : Interface n) (a : Inputs n) (m : Mark) (g : Defs n k) (p : Body n k)
    (ceiling : check .read (infer g p) s capAll) (leak : ¬ safeAt g p a m) :
    Evidence (.mark s a m) :=
  .mark s a m g p ceiling false (by simp [leak])

-- An indexed list checks row alignment, including the inputs and exact marks.
inductive Attached : List Row → Type
  | endTable : Attached []
  | row {r : Row} {rs} (id : String) (e : id = r.key)
      (ev : Evidence r.q) (tail : Attached rs) : Attached (r :: rs)
def answers {rs} : Attached rs → List (String × String)
  | .endTable => []
  | .row id _ ev rest => (id,ev.answer) :: answers rest

def evidence : Attached Table.rows :=
  .row "M1" rfl (good _ _ _ noDefs runner (by decide) (by decide)) <|
  .row "M2" rfl (good _ _ _ noDefs runner (by decide) (by decide)) <|
  .row "M3" rfl (bad _ _ _ noDefs runner (by decide) runLeak) <|
  .row "M4" rfl (good _ _ _ noDefs runner (by decide) (by decide)) <|
  .row "M5" rfl (good _ _ _ noDefs runner (by decide) (by decide)) <|
  .row "M6" rfl (good _ _ _ noDefs runner (by decide) (by decide)) <|
  .row "S1" rfl (good _ _ _ noDefs x (by decide) (by decide)) <|
  .row "S2" rfl (good _ _ _ noDefs y (by decide) (by decide)) <|
  .row "S3" rfl (good _ _ _ noDefs x (by decide) (by decide)) <|
  .row "S4" rfl (good _ _ _ noDefs y (by decide) (by decide)) <|
  .row "S5" rfl (good _ _ _ noDefs x (by decide) (by decide)) <|
  .row "S6" rfl (good _ _ _ noDefs y (by decide) (by decide)) <|
  .row "S7" rfl (good _ _ _ noDefs xy (by decide) (by decide)) <|
  .row "S8" rfl (good _ _ _ noDefs y (by decide) (by decide)) <|
  .row "S9" rfl (good _ _ _ noDefs x (by decide) (by decide)) <|
  .row "S10" rfl (good _ _ _ noDefs x (by decide) (by decide)) <|
  .row "S11" rfl (good _ _ _ noDefs x (by decide) (by decide)) <|
  .row "S12" rfl (bad _ _ _ noDefs y (by decide) secondLeak) <|
  .row "H1" rfl (good _ _ _ noDefs optional (by decide) (by decide)) <|
  .row "H2" rfl (bad _ _ _ noDefs partialCatch (by decide) partialLeak) <|
  .row "H3" rfl (.mark _ _ _ noDefs logged (by decide) true ⟨fun _ => rfl,fun _ => harmlessLog⟩) <|
  .row "H4" rfl (good _ _ _ noDefs prep (by decide) (by decide)) <|
  .row "H5" rfl (good _ _ _ noDefs together (by decide) (by decide)) <|
  .row "H6" rfl (good _ _ _ noDefs optional (by decide) (by decide)) <|
  .row "R1" rfl (good _ _ _ (loop false) entry (by decide) (by decide)) <|
  .row "R2" rfl (bad _ _ _ (loop true) entry (by decide) recursiveLeak) <|
  .row "R3" rfl (good _ _ _ (loop true) entry (by decide) (by decide)) <|
  .row "I1" rfl .slot <|
  .row "I2" rfl (good _ _ _ noDefs done (by decide) (by decide)) <|
  .row "I3" rfl (good _ _ _ noDefs done (by decide) (by decide)) <|
  .row "I4" rfl (good _ _ _ noDefs done (by decide) (by decide)) <|
  .row "I5" rfl (bad _ _ _ noDefs yes (by decide) abstractLeak) <|
  .row "I6" rfl .slot <|
  .row "V1" rfl .slot <|
  .row "V2" rfl (bad _ _ _ noDefs runner (by decide) runLeak) <|
  .row "V3" rfl .slot <|
  .row "V4" rfl (bad _ _ _ noDefs runner (by decide) runLeak) <|
  .row "V5" rfl .slot <|
  .row "V6" rfl .slot <|
  .row "V7" rfl .slot <|
  .row "V8" rfl .slot <|
  .row "V9" rfl .slot <|
  .row "V10" rfl .slot .endTable
end Dep.Review
