import EffectInference.Profiles
namespace Dep.Knot
variable {n k : Nat}

-- Resolved bodies. A call here invokes a group member. Its arguments
-- are delayed nullary callback bodies. Put eager argument computations
-- in seq before the call. Unused columns in a smaller signature are inert.
inductive Expr (n k : Nat) where
  | prim (o : Obs)
  | invoke (i : Fin n)
  | call (j : Fin k) (args : Fin n → Expr n k)
  | seq (p q : Expr n k)
  | either (p q : Expr n k)
  | protect (covers : Bool) (p handler : Expr n k)
  | require (wanted : Axis → Option Bool) (p : Expr n k)

abbrev Block (n k : Nat) := Fin k → Expr n k

-- Remove a protected failure contribution ONLY from the escaping
-- summary. The obligations pass will still enter the entire subtree.
def lower (d : Axis) : Expr n k → Recur.Term n k n
  | .prim o => .prim (o.bit d)
  | .invoke i => .invoke i
  | .call j args => .call j fun i => lower d (args i)
  | .seq p q | .either p q => .seq (lower d p) (lower d q)
  | .protect c p h =>
    if c && d == .failure then lower d h else .seq (lower d p) (lower d h)
  | .require _ p => lower d p

def group (g : Block n k) (d : Axis) : Recur.Group n k := fun j => lower d (g j)
def sol (g : Block n k) (d : Axis) := Recur.solve (group g d)
def effect (g : Block n k) (d : Axis) (p : Expr n k) :=
  Recur.eval (sol g d) (lower d p)

theorem oneStep (g : Block n k) (d : Axis) (j : Fin k) : effect g d (g j) = sol g d j :=
  congrFun (Recur.fixed (group g d)) j

theorem additive (g : Block n k) (d : Axis) (p : Expr n k) : Additive (effect g d p) :=
  Recur.additive _ (Recur.iterAdd _ _) _

theorem least (g : Block n k) (d : Axis) (u : Recur.Sol n k)
    (a : Recur.AllAdd u) (h : Recur.Le (Recur.step (group g d) u) u) :
    Recur.Le (sol g d) u := Recur.least _ _ a h _

-- A trace semantics independent of lower. An observation can stop
-- before the next recursive unfolding. A callback may be invoked
-- zero or many times, with only the chosen branch actually running.
abbrev Action := Obs → Prop
abbrev Dispatch (n k : Nat) := Fin k → Allowed n → Action
def run (r : Dispatch n k) (cb : Allowed n) : Expr n k → Action
  | .prim u => fun o => o = u
  | .invoke i => cb i
  | .call j args => r j (fun i => run r cb (args i))
  | .either p q => fun o => run r cb p o ∨ run r cb q o
  | .seq p q => fun o =>
      (run r cb p o ∧ o.stop ≠ .done) ∨
      ∃ u v, run r cb p u ∧ u.stop = .done ∧ run r cb q v ∧ o = u.thenDo v
  | .protect c p h => fun o =>
      (run r cb p o ∧ (c = true → o.stop ≠ .raised)) ∨
      ∃ u v, run r cb p u ∧ u.stop = .raised ∧ run r cb h v ∧ o = u.thenDo v
  | .require _ p => run r cb p

def unfoldAt (g : Block n k) : Nat → Dispatch n k
  | 0 => fun _ _ o => o = ⟨[],.paused⟩
  | f+1 => fun j cb => run (unfoldAt g f) cb (g j)

def bounded (d : Axis) (cb : Allowed n) (x : Env n) :=
  ∀ i o, cb i o → o.bit d → x i
def soundAt (g : Block n k) (d : Axis) (r : Dispatch n k) :=
  ∀ j cb x, bounded d cb x → ∀ o, r j cb o → o.bit d → sol g d j x

theorem bodySound (g : Block n k) (d : Axis) (r : Dispatch n k) (hr : soundAt g d r)
    (cb : Allowed n) (x : Env n) (ok : bounded d cb x) (p : Expr n k) :
    ∀ o, run r cb p o → o.bit d → effect g d p x := by
  induction p with
  | prim u => rintro _ rfl; exact id
  | invoke i => exact ok i
  | call j args ih =>
    exact hr j _ (fun i => effect g d (args i) x) ih
  | require _ _ ih => exact ih
  | either p q ih ij =>
    intro o h a
    change (_ || _) = true
    exact Bool.or_eq_true_iff.mpr ((show run r cb p o ∨ run r cb q o from h).imp
      (fun b => ih o b a) (fun b => ij o b a))
  | seq p q ih ij =>
    intro o h a
    apply Bool.or_eq_true_iff.mpr
    rw [run] at h
    rcases h with ⟨p,_⟩|⟨u,v,p,_,q,rfl⟩
    · exact .inl (ih _ p a)
    cases d
    · rw [traceOr] at a
      exact (Bool.or_eq_true_iff.mp a).imp (ih _ p) (ij _ q)
    · exact .inr (ij _ q a)
  | protect c p h ih ij =>
    intro o R a
    rw [run] at R
    rcases R with ⟨b,pass⟩|⟨u,v,b,_,handler,rfl⟩
    · cases d with
      | world => cases c <;> exact Bool.or_eq_true_iff.mpr (.inl (ih _ b a))
      | failure =>
        cases c
        · exact Bool.or_eq_true_iff.mpr (.inl (ih _ b a))
        · exact False.elim (pass rfl (by simpa [Obs.bit] using a))
    · cases d with
      | world =>
        rw [traceOr] at a
        cases c <;> exact Bool.or_eq_true_iff.mpr ((Bool.or_eq_true_iff.mp a).imp (ih _ b) (ij _ handler))
      | failure =>
        cases c
        · exact Bool.or_eq_true_iff.mpr (.inr (ij _ handler a))
        · exact ij _ handler a

theorem sound (g : Block n k) (d : Axis) (fuel : Nat) : soundAt g d (unfoldAt g fuel) := by
  induction fuel with
  | zero =>
    intro j cb x ok o r
    rw [unfoldAt] at r
    subst o
    cases d <;> simp [Obs.bit]
  | succ f ih =>
    intro j cb x ok
    rw [← oneStep]
    exact bodySound g d _ ih cb x ok (g j)
end Dep.Knot
