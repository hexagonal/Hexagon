import Effects.Table
/- Domain and dependency counterexamples, one axis. -/
namespace Dep.Slots
variable {n p : Nat}

/- 1. A function in a shared slot has TWO kinds of input. `g` are callbacks its maker
   was handed (fixed when the slot is made). `y` are its own (fresh at each call). Its
   type also says which `y` it accepts. -/
structure Fn (p : Nat) where
  accepts : Env p
  acts : Env p → Bool
def le (x y : Env p) := ∀ i, x i → y i
-- May a function typed `s` be used where `t` is promised?
def fitsAs (s t : Fn p) := le t.accepts s.accepts ∧ ∀ y, le y t.accepts → s.acts y → t.acts y
theorem shared (s t : Fn p) : (fitsAs s t ∧ fitsAs t s) ↔
    s.accepts = t.accepts ∧ ∀ y, le y s.accepts → s.acts y = t.acts y := by
  constructor
  · rintro ⟨⟨a,b⟩,c,d⟩
    have e : s.accepts = t.accepts := funext fun i => Bool.eq_iff_iff.mpr ⟨c i,a i⟩
    exact ⟨e,fun y h => Bool.eq_iff_iff.mpr ⟨b y (e ▸ h),d y h⟩⟩
  · rintro ⟨e,h⟩
    exact ⟨⟨fun i => e ▸ id,fun y k => by rw [h y (e ▸ k)]; exact id⟩,
      fun i => e ▸ id,fun y k => by rw [h y k]; exact id⟩

-- V9 compares two rules under ONE given domain and accepts. If one alias of the slot
-- accepts any function and the other only silent ones, the same comparison still
-- accepts, and the slots are not interchangeable.
def anyOwn : Fn 1 := ⟨allOn,fun y => y 0⟩
def silentOwn : Fn 1 := ⟨zero,fun _ => false⟩
theorem domainMissing :
    check .both (Table.sig runner) Table.silent Table.off = true ∧
    (∀ y, le y silentOwn.accepts → anyOwn.acts y = silentOwn.acts y) ∧
    ¬ (fitsAs anyOwn silentOwn ∧ fitsAs silentOwn anyOwn) := by
  refine ⟨by decide,?_,?_⟩
  · intro y h
    have := h 0
    cases e : y 0
    · exact e
    · exact absurd (this e) (by decide)
  · rw [shared]; rintro ⟨e,_⟩
    exact absurd (congrFun e 0) (by decide)
-- What goes wrong: a body checked for silent callbacks only, written through the
-- second alias, then run through the first with a callback that writes.
theorem domainEscape : call (Table.sig runner) Table.off .bare = true ∧
    Runs noDefs (input write) runner write ∧ write.bit .world = true :=
  ⟨by decide,.callback rfl,rfl⟩

/- 2. Verdict V1 asks "same unary dependency both ways". Its one input does not say whose
   callback it is. With both kinds kept apart the two sources differ, and they agree
   whenever the same function is handed to both. -/
def own (_ y : Bool) := y
def captured (g _ : Bool) := g
theorem whose : (∀ b, own b b = captured b b) ∧ own false true ≠ captured false true ∧
    own true false ≠ captured true false := by decide
/- 4. Precision can also lose a correct program. `one(a, b)` makes a cell holding
   `() => b!()`, `two(a, b)` one holding `() => { a!(); b!() }`, and an `if` joins
   `one(save, noop)` with `two(save, noop)`. -/
def both2 : Rule 2 := anyOn
def saveNoop : Env 2 := single 0
theorem precisionCosts : face (widen second) saveNoop = face (widen both2) saveNoop ∧
    second saveNoop ≠ both2 saveNoop := by decide
/- 8. H3 is a CORRECT program that the rule refuses. A handler for expected failure
   only never runs on a callback that cannot fail. -/
theorem handlerSilent (cb : Allowed 1) (quietOnly : ∀ i v, cb i v → ∀ d, v.bit d = false)
    (o : Obs) (run : Runs noDefs cb logged o) : ∀ d, o.bit d = false := by
  unfold logged runner at run
  cases run with
  | cut => intro d; cases d <;> rfl
  | pass r _ =>
    cases r with
    | cut => intro d; cases d <;> rfl
    | callback h => exact quietOnly _ _ h
  | caught r e _ =>
    cases r with
    | cut => contradiction
    | callback h => have := quietOnly _ _ h .failure; simp [Obs.bit,e] at this
end Dep.Slots
