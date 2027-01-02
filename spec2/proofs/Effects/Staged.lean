import Effects.Values
namespace Dep.Values
open Dep.Param Dep.Recur
variable {n b k m : Nat}

-- Obtaining a value has its own contribution. Observing a later
-- invocation in a handled expression cannot erase acquisition.
structure Made (n b k m : Nat) where
  now : E n b k
  later : Plan n b k m

def obtainThen (f : Made n b k m) (y : Fin m → E n b k) :=
  E.join f.now (plug y f.later)

theorem separate (s : Sol n k) (p : Env b) (x : Env n) (f : Made n b k m)
    (y : Fin m → E n b k) :
    eval s (freeze p (obtainThen f y)) x =
      (eval s (freeze p f.now) x ||
        readAt s p x (fun i => eval s (freeze p (y i)) x) f.later) := by
  simp only [obtainThen,freeze,eval,plugged]

-- Let-binding and multiple invocations versus evaluating the maker
-- twice. Independent observations witness the different traces.
def twice (f a b : Obs) : Obs := (f.thenDo a).thenDo b
def log (i : Nat) : Obs := ⟨[i],.done⟩
theorem once :
    (twice (log 0) (log 1) (log 2)).trace = [0,1,2] ∧
    (twice (log 0) (log 1) ((log 0).thenDo (log 2))).trace = [0,1,0,2] := by decide

-- One member with two stages. Stage 0 runs a. Stage 1 runs b at
-- the base case and otherwise saves the next stage and calls it.
-- Both stages use the same padded input vector (a,b).
def saved : Made 2 0 2 1 :=
  ⟨.call 0 (fun i => if i = 0 then .arg 0 else .const false),
   .use 1 (fun i => if i = 0 then .held (.arg 0) else .fresh 0)⟩
def staged : G 2 0 2 := fun j =>
  if j = 0 then .arg 0 else .join (.arg 1) (obtainThen saved (fun _ => .arg 1))

theorem twoStages :
    (Param.publish staged 0 zero).run (single 1) = false ∧
    (Param.publish staged 0 zero).run (single 0) ∧
    (Param.publish staged 1 zero).run (single 1) ∧
    (Param.publish staged 1 zero).run (single 0) ∧
    (Param.publish staged 1 zero).run zero = false := by decide

-- A resolved direct alias in a body, a quiet replacement, passing
-- through a broad receiver, and a member that is only stored.
def alias : Plan 1 0 1 1 := direct 0
def recurWith (arg : E 1 0 1) : G 1 0 1 :=
  fun _ => .join (.arg 0) (plug (fun _ => arg) alias)
def ignored : G 1 0 1 := fun _ => .join (.arg 0) (.const false)
def silentEdge : E 1 0 1 := plug (fun _ => .const false) alias

theorem throughReceiver :
    (Param.publish (recurWith (.arg 0)) 0 zero).run zero = false ∧
    (Param.publish (recurWith (.const true)) 0 zero).run zero ∧
    (Param.publish ignored 0 zero).run zero = false ∧
    atSite (recurWith (.const false)) silentEdge (pair allOn zero) = false := by decide

-- Neither the alias nor a call mark can create an action in a cycle.
-- A written upper result is an independent commitment.
def plain : G 1 0 1 := fun _ => plug E.arg alias
def asserted : G 1 0 1 := fun _ => .const true
theorem cycle :
    (Param.publish plain 0 zero).run allOn = false ∧
    (Param.publish asserted 0 zero).run zero = true := by decide

-- Solving a single alias by consulting a partial table can lose a
-- dependency. At approximation zero member 1 is silent. Its body
-- subsequently supplies an action at the base case.
def delayed : Group 1 2 := fun j =>
  if j = 0 then .call 1 (fun _ => .invoke 0)
  else .seq (.prim true) (.call 0 (fun _ => .invoke 0))
theorem premature :
    eval (iter delayed 0) (delayed 0) zero = false ∧
    solve delayed 0 zero = true := by decide
end Dep.Values

namespace Dep.Values
open Dep.Param

-- An operational check of the saved-stage example. Each acquisition
-- runs a once, including the base case. The final b runs only if all
-- acquisitions finish. The model uses the same given observations at
-- each depth. The effect bound does not claim a number of invocations.
def follow (a b : Obs) := if a.stop = .done then a.thenDo b else a
def execute : Nat → Obs → Obs → Obs
  | 0,a,b => follow a b
  | n+1,a,b => follow a (execute n a b)

theorem followLe (a b : Obs) (d : Axis) :
    (follow a b).bit d → a.bit d ∨ b.bit d := by
  unfold follow
  split
  · cases d
    · rw [traceOr]; exact Bool.or_eq_true_iff.mp
    · exact fun h => .inr h
  · exact fun h => .inl h

theorem runBound (n : Nat) (a b : Obs) (d : Axis) :
    (execute n a b).bit d → a.bit d ∨ b.bit d := by
  induction n with
  | zero => exact followLe _ _ _
  | succ n ih =>
    intro h
    exact (followLe a (execute n a b) d h).elim Or.inl ih

def incoming (a b : Obs) (d : Axis) : Env 2 := fun i => if i = 0 then a.bit d else b.bit d
theorem savedSafe (n : Nat) (a b : Obs) (d : Axis) :
    (execute n a b).bit d → (Param.publish staged 1 zero).run (incoming a b d) := by
  intro h
  have p := monotone _ (codeAdd (Param.publish staged 1 zero))
  rcases runBound n a b d h with ha|hb
  · exact p (single 0) _ (by intro i m; simp [single] at m; subst i; exact ha)
      twoStages.2.2.2.1
  · exact p (single 1) _ (by intro i m; simp [single] at m; subst i; exact hb)
      twoStages.2.2.1

theorem stopsEarly (n : Nat) (a b : Obs) (h : a.stop ≠ .done) : execute n a b = a := by
  cases n <;> simp [execute,follow,h]

-- Branches and an invariant slot. The direct member follows its
-- parameter. An always-loud branch can be read under a broader
-- contract. It cannot be admitted back into the narrower slot.
def precise : Plan 1 0 1 1 := direct 0
def broad : Plan 1 0 1 1 := .held (.const true)
def dummy : Fin 2 → Code 0 := fun _ => ⟨true,zero⟩
def fwd := recurWith (.arg 0)
theorem mixed :
    Param.accepts (bounds fwd precise broad dummy) ∧
    ¬ Param.accepts (bounds fwd broad precise dummy) ∧
    ¬ Param.accepts (bounds fwd (.choice precise broad) precise dummy) ∧
    Param.accepts (bounds fwd (.choice precise broad) broad dummy) := by decide
end Dep.Values
