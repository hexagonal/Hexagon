import Effects.Basis
namespace Dep

-- A resolved invocation body. Inputs and recursive calls have stable identities.
-- Recursive edges forward the group's environment unchanged.
inductive Axis | world | failure deriving DecidableEq, Repr
inductive Stop | done | raised | fault | paused deriving DecidableEq, Repr
structure Obs where
  trace : List Nat
  stop : Stop
  deriving Repr

def Obs.bit (o : Obs) : Axis → Bool
  | .world => !o.trace.isEmpty
  | .failure => o.stop == .raised
def Obs.thenDo (p q : Obs) : Obs := ⟨p.trace ++ q.trace,q.stop⟩

inductive Body (n k : Nat)
  | prim (o : Obs)
  | invoke (i : Fin n)
  | recur (j : Fin k)
  | seq (p q : Body n k)
  | either (p q : Body n k)
  | protect (covers : Bool) (p handler : Body n k)

variable {n k : Nat}
abbrev Defs (n k : Nat) := Fin k → Body n k
def Body.lower (d : Axis) : Body n k → Effects.Formula k
  | .prim o => .bit (o.bit d)
  | .invoke i => .input i.val
  | .recur j => .recCall j
  | .seq p q | .either p q => .join (p.lower d) (q.lower d)
  | .protect c p h => .handle (c && d == .failure) (p.lower d) (h.lower d)

def pad (x : Env n) : Effects.Callbacks := fun i => if h : i < n then x ⟨i,h⟩ else false
def lowerDefs (g : Defs n k) (d : Axis) : Effects.Group k := fun j => (g j).lower d
def report (g : Defs n k) (b : Body n k) (d : Axis) (x : Env n) :=
  Effects.eval (pad x) (Effects.solve (lowerDefs g d) (pad x)) (b.lower d)

theorem affine (g : Defs n k) (b : Body n k) (d : Axis) : Additive (report g b d) := by
  intro x y
  have p : pad (union x y) = Effects.disj (pad x) (pad y) := by
    funext i; by_cases t : i < n <;> simp [pad,t,union,Effects.disj]
  unfold report
  rw [p,Effects.callbackJoin,Effects.unionLaw]

theorem publish (g : Defs n k) (b : Body n k) (d : Axis) :
    (encode (report g b d)).run = report g b d := reconstruct _ (affine g b d)

theorem inGroup (g : Defs n k) (j : Fin k) (d : Axis) (x : Env n) :
    report g (g j) d x = report g (.recur j) d x :=
  congrFun (Effects.fixed (lowerDefs g d) (pad x)) j

theorem principal (g : Defs n k) (d : Axis) (x : Env n) (upper : Env k)
    (h : ∀ i, Effects.eval (pad x) upper ((g i).lower d) → upper i) :
    ∀ i, report g (.recur i) d x → upper i :=
  Effects.least (lowerDefs g d) (pad x) upper h

-- Derivations include finite prefixes of divergent runs. Recording a prefix
-- is allowed anywhere, including before the next recursive unfolding.
abbrev Allowed (n : Nat) := Fin n → Obs → Prop
inductive Runs (g : Defs n k) (cb : Allowed n) : Body n k → Obs → Prop
  | cut {p} : Runs g cb p ⟨[],.paused⟩
  | primitive {o} : Runs g cb (.prim o) o
  | callback {i o} : cb i o → Runs g cb (.invoke i) o
  | recurse {j o} : Runs g cb (g j) o → Runs g cb (.recur j) o
  | early {p q r} : Runs g cb p r → r.stop ≠ .done → Runs g cb (.seq p q) r
  | next {p q r s} : Runs g cb p r → r.stop = .done → Runs g cb q s →
      Runs g cb (.seq p q) (r.thenDo s)
  | left {p q r} : Runs g cb p r → Runs g cb (.either p q) r
  | right {p q r} : Runs g cb q r → Runs g cb (.either p q) r
  | pass {c p h r} : Runs g cb p r → (c = true → r.stop ≠ .raised) →
      Runs g cb (.protect c p h) r
  | caught {c p h r s} : Runs g cb p r → r.stop = .raised → Runs g cb h s →
      Runs g cb (.protect c p h) (r.thenDo s)

theorem traceOr (r s : Obs) :
    (r.thenDo s).bit .world = (r.bit .world || s.bit .world) := by
  simp [Obs.bit,Obs.thenDo]; cases r.trace <;> rfl

theorem sound {g : Defs n k} {cb : Allowed n} {p : Body n k} {o : Obs}
    (run : Runs g cb p o) (d : Axis) (x : Env n)
    (ok : ∀ i v, cb i v → v.bit d → x i) : o.bit d → report g p d x := by
  induction run with
  | cut => cases d <;> simp [Obs.bit]
  | primitive => exact id
  | callback h => simpa [report,Body.lower,Effects.eval,pad] using ok _ _ h
  | recurse _ ih => rw [← inGroup]; exact ih
  | early _ _ ih | left _ ih =>
    simp only [report,Body.lower,Effects.eval,Bool.or_eq_true]
    exact fun a => .inl (ih a)
  | right _ ih =>
    simp only [report,Body.lower,Effects.eval,Bool.or_eq_true]
    exact fun a => .inr (ih a)
  | next _ _ _ ih ij =>
    cases d
    · rw [traceOr]
      simp only [report,Body.lower,Effects.eval,Bool.or_eq_true] at *
      grind
    · intro a
      exact Bool.or_eq_true_iff.mpr (.inr (ij a))
  | @pass c p h r _ allowed ih =>
    cases d <;> cases c <;>
      simp [report,Body.lower,Effects.eval,Obs.bit] at * <;> grind
  | caught _ _ _ ih ij =>
    cases d
    · rw [traceOr]
      simp [report,Body.lower,Effects.eval] at *; grind
    · intro a
      exact Bool.or_eq_true_iff.mpr (.inl (ij a))

theorem boundary {g : Defs n k} {cb : Allowed n} {p : Body n k} {o : Obs}
    (run : Runs g cb p o) (d : Axis) (x : Env n)
    (ok : ∀ i v, cb i v → v.bit d → x i)
    (contract : Code n) (check : fits (report g p d) contract.run) :
    o.bit d → contract.run x :=
  fun h => (complete _ _ (affine _ _ _) (codeAdd _)).mp check x (sound run d x ok h)
end Dep
