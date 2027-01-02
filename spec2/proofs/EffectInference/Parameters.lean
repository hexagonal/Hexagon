import EffectInference.Examples
namespace Dep.Param
open Dep.Recur
variable {n b k : Nat}

-- Each axis separately. The n columns vary at each invocation.
-- The b permission bits belong to the definition, even on a recursive edge.
inductive E (n b k : Nat) where
  | const (v : Bool)
  | arg (i : Fin n)
  | perm (i : Fin b)
  | join (l r : E n b k)
  | call (j : Fin k) (args : Fin n → E n b k)
abbrev G (n b k : Nat) := Fin k → E n b k

def pair {A : Type} (x : Fin n → A) (p : Fin b → A) : Fin (n+b) → A :=
  Fin.addCases (motive := fun _ => A) x p
@[simp] theorem left {A : Type} (x : Fin n → A) (p : Fin b → A) (i : Fin n) :
    pair x p (Fin.castAdd b i) = x i := Fin.addCases_left i
@[simp] theorem right {A : Type} (x : Fin n → A) (p : Fin b → A) (i : Fin b) :
    pair x p (Fin.natAdd n i) = p i := Fin.addCases_right i

-- Independent reference calculation after substituting a fixed choice.
def freeze (p : Env b) : E n b k → Term n k n
  | .const v => .prim v
  | .arg i => .invoke i
  | .perm i => .prim (p i)
  | .join l r => .seq (freeze p l) (freeze p r)
  | .call j a => .call j fun i => freeze p (a i)

-- One finite symbolic calculation. Only the first n arguments change.
def liftE : E n b k → Term (n+b) k (n+b)
  | .const v => .prim v
  | .arg i => .invoke (Fin.castAdd b i)
  | .perm i => .invoke (Fin.natAdd n i)
  | .join l r => .seq (liftE l) (liftE r)
  | .call j a => .call j (pair (fun i => liftE (a i)) (fun i => .invoke (Fin.natAdd n i)))

def frozen (g : G n b k) (p : Env b) : Group n k := fun j => freeze p (g j)
def lifted (g : G n b k) : Group (n+b) k := fun j => liftE (g j)

theorem commutes (p : Env b) (s : Sol (n+b) k) (t : Sol n k)
    (h : ∀ j x, s j (pair x p) = t j x) (e : E n b k) (x : Env n) :
    eval s (liftE e) (pair x p) = eval t (freeze p e) x := by
  induction e with
  | const v => rfl
  | arg i | perm i => simp [liftE,freeze,eval]
  | join l r ih ij => simp only [liftE,freeze,eval,ih,ij]
  | call j a ih =>
    simp only [liftE,freeze,eval]
    rw [← h]
    apply congrArg (s j)
    funext i
    cases i using Fin.addCases with
    | left i => simp only [left,ih]
    | right i => simp only [right,eval]

theorem rounds (g : G n b k) (p : Env b) (a : Nat) :
    ∀ j x, iter (lifted g) a j (pair x p) = iter (frozen g p) a j x := by
  induction a with
  | zero => intro _ _; rfl
  | succ a ih => exact fun j x => commutes _ _ _ ih (g j) x

theorem late (g : Group n k) (a : Nat) : iter g (k*(n+1)+a) = solve g := by
  induction a with
  | zero => rfl
  | succ a ih => rw [← Nat.add_assoc,iter,ih,fixed]

-- Exactly the solution obtained by solving separately at *each*
-- permission setting. The implementation never needs to perform those solves.
theorem specialize (g : G n b k) (p : Env b) (j : Fin k) (x : Env n) :
    solve (lifted g) j (pair x p) = solve (frozen g p) j x := by
  have t := rounds g p (k*((n+b)+1)+k*(n+1)) j x
  rw [late,Nat.add_comm (k*((n+b)+1)) (k*(n+1)),late] at t
  exact t

def atSite (g : G n b k) (e : E n b k) := eval (solve (lifted g)) (liftE e)
theorem siteSpec (g : G n b k) (e : E n b k) (p : Env b) (x : Env n) :
    atSite g e (pair x p) = eval (solve (frozen g p)) (freeze p e) x :=
  commutes _ _ _ (specialize g p) e x

-- Each formal position is measured at a separately resolved additive
-- upper bound, including ordinary projections, constants and joins.
def row (g : G n b k) (e : E n b k) (caps : Fin n → Code b) : Code b :=
  encode (fun p => atSite g e (pair (fun i => (caps i).run p) p))

theorem rowSpec (g : G n b k) (e : E n b k) (caps : Fin n → Code b) (p : Env b) :
    (row g e caps).run p =
      eval (solve (frozen g p)) (freeze p e) (fun i => (caps i).run p) := by
  have add : Additive (fun v => atSite g e (pair (fun i => (caps i).run v) v)) := by
    apply Dep.subst _ (Recur.additive _ (iterAdd _ _) _)
    intro i
    cases i using Fin.addCases with
    | left i => simp only [left]; exact codeAdd _
    | right i => simp only [right]; intro _ _; rfl
  exact (congrFun (reconstruct _ add) p).trans (siteSpec g e p _)

def publish (g : G n b k) (j : Fin k) (p : Env b) : Code n :=
  encode (fun x => solve (lifted g) j (pair x p))
theorem published (g : G n b k) (j : Fin k) (p : Env b) :
    (publish g j p).run = solve (frozen g p) j := by
  unfold publish
  simp only [specialize]
  exact reconstruct _ (iterAdd _ _ _)
end Dep.Param
