import Effects.Table
namespace Dep
namespace Demo
-- A small core for the two-callback example. Calling the factory
-- evaluates a once. The closure retains b without evaluating it.
def before (a : Obs) (b : Obs) : List Nat × Stop × Option Obs :=
  (a.trace,a.stop,if a.stop == .done then some b else none)
def resume (v : List Nat × Stop × Option Obs) : Obs :=
  match v.2.2 with
  | none => ⟨v.1,v.2.1⟩
  | some b => ⟨v.1 ++ b.trace,b.stop⟩

theorem strict (a b : Obs) :
    (before a b).1 = a.trace ∧ (before a b).2.1 = a.stop ∧
    ((before a b).2.2 = some b ↔ a.stop = .done) ∧
    (a.stop ≠ .done → resume (before a b) = a) ∧
    (a.stop = .done → resume (before a b) = a.thenDo b) := by
  cases a with
  | mk w s => cases s <;> simp [resume,before,Obs.thenDo]

def pair (a b : Obs) : Allowed 2 := fun i v => v = if i == 0 then a else b

theorem simulate (a b : Obs) : Runs noDefs (pair a b) Table.xy (resume (before a b)) := by
  by_cases h : a.stop = .done
  · rw [(strict a b).2.2.2.2 h]
    exact .next (.callback rfl) h (.callback rfl)
  · rw [(strict a b).2.2.2.1 h]
    exact .early (.callback rfl) h

-- Every claimed possible bit has a concrete witness at its invocation
-- in this example, for every independent choice of the two input effects.
def witness (w f : Bool) : Obs := ⟨if w then [42] else [], if f then .raised else .done⟩
def allowed (a : Inputs 2) : Allowed 2 := fun i v => ∀ d, v.bit d → a d i
theorem existsBit (w f : Bool) (d : Axis) :
    (witness w f).bit d = (if d == .world then w else f) := by
  cases d <;> cases w <;> cases f <;> rfl
theorem realizable (a : Inputs 2) (i : Fin 2) (d : Axis) :
    use (Table.sig (.invoke i)) a d ↔
    ∃ o, Runs noDefs (allowed a) (.invoke i) o ∧ o.bit d := by
  constructor
  · intro h
    let v := witness (a .world i) (a .failure i)
    have b : ∀ t, v.bit t = a t i := by intro t; unfold v; rw [existsBit]; cases t <;> rfl
    refine ⟨v, .callback (fun t => by simp [b]),?_⟩
    rw [b]
    simp [Table.sig,use,infer,publish,report,Effects.eval,Body.lower,pad] at h
    exact h
  · rintro ⟨o,r,bit⟩
    unfold Table.sig use infer
    rw [publish]
    exact sound r d _ (fun _ _ hv => hv d) bit

-- Even when a may fail, it can return normally. b can therefore run.
theorem reachable (a : Inputs 2) (d : Axis) :
    use (Table.sig later) a d ↔
    ∃ v w, allowed a 0 v ∧ (before v w).2.2 = some w ∧ allowed a 1 w ∧ w.bit d := by
  unfold Table.sig; rw [(stages a d).2]
  constructor
  · intro h
    let w := witness (a .world 1) (a .failure 1)
    have e : ∀ t, w.bit t = a t 1 := by intro t; unfold w; rw [existsBit]; cases t <;> rfl
    exact ⟨quiet,w,fun t => by cases t <;> simp [quiet,Obs.bit],rfl,fun t => by simp [e],(e d).trans h⟩
  · rintro ⟨_,_,_,_,b,h⟩; exact b d h

-- If the input events coincide on the wire, laundering a fault or a prefix
-- as a return would still be incorrect.
theorem sameBits (s : Stop) (h : s ≠ .raised) :
    (∀ d, (Obs.mk [] s).bit d = quiet.bit d) ∧ (before ⟨[],s⟩ write).2.1 = s := by
  cases s <;> first | contradiction | exact ⟨by intro d; cases d <;> rfl,rfl⟩
end Demo
end Dep
