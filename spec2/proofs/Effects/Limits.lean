import Effects.Link
namespace Dep
variable {n k : Nat}

-- An unknown higher-order demand and a separately unknown effect.
-- Even an upper approximation by the most precise disjunction is ambiguous.
def Best (source f : Rule n) :=
  Additive f ∧ Below source f ∧ ∀ g, Additive g → Below source g → Below f g

theorem noBest : ¬ ∃ f, Best both f := by
  rintro ⟨f,h,le,minimal⟩
  have a := minimal first (fun _ _ => rfl) (fun _ p => (Bool.and_eq_true _ _).mp p |>.1)
  have b := minimal second (fun _ _ => rfl) (fun _ p => (Bool.and_eq_true _ _).mp p |>.2)
  have pos := le (union (single 0) (single 1)) rfl
  rw [h,Bool.or_eq_true] at pos
  rcases pos with l|r
  · exact Bool.false_ne_true (b _ l)
  · exact Bool.false_ne_true (a _ r)

-- An OR of two unknown sources cannot in general be inverted, even though
-- computing the least output for settled sources is straightforward.
theorem forward (g : Defs n k) (p : Body n k) (d : Axis) :
    Best (report g p d) (infer g p d).run := by
  unfold infer
  rw [publish]
  exact ⟨affine _ _ _,fun _ => id,fun _ _ h => h⟩

-- A known runner (possibly a wrapper around another one) is harmless.
-- The two possible demand choices are fixed before substitution.
def fixedDemand (uses : Bool) : Rule 1 := fun x => uses && x 0
theorem fixedRunner (uses : Bool) (f : Rule n) (hf : Additive f) :
    Additive (fun x => fixedDemand uses (fun _ => f x)) := by
  exact subst _ (by intro x y; cases uses <;> rfl : Additive (fixedDemand uses))
    (fun _ => f) (fun _ => hf)

-- Revealing a partial capability at a boundary does not in general commute
-- with specialising a caller. A lost dependency cannot be recovered.
def quietArg : Rule 1 := fun _ => false
def callerArgs (x : Env 1) : Env 2 := fun j => if j == 0 then false else x 0
theorem cannotRecover :
    (∀ x, first (callerArgs x) = quietArg x) ∧
    face (widen first) (callerArgs allOn) ≠ quietArg allOn := by
  exact ⟨fun _ => rfl,by decide⟩

-- Reordering a fixed recursive dependency graph, including its edges.
def rename (p : Fin k → Fin k) : Body n k → Body n k
  | .prim o => .prim o
  | .invoke i => .invoke i
  | .recur i => .recur (p i)
  | .seq a b => .seq (rename p a) (rename p b)
  | .either a b => .either (rename p a) (rename p b)
  | .protect c a b => .protect c (rename p a) (rename p b)

theorem renamed (p : Fin k → Fin k) (b : Body n k) (d : Axis) (x : Env n)
    (s t : Env k) (h : ∀ i, t (p i) = s i) :
    Effects.eval (pad x) t ((rename p b).lower d) = Effects.eval (pad x) s (b.lower d) := by
  induction b <;> simp_all [rename,Body.lower,Effects.eval]

theorem stable (p : Fin k → Fin k) (g g' : Defs n k) (h : ∀ j, g' (p j) = rename p (g j))
    (d : Axis) (x : Env n) (b : Body n k) :
    report g' (rename p b) d x = report g b d x := by
  have e : ∀ a i, Effects.iter (lowerDefs g' d) (pad x) a (p i) =
      Effects.iter (lowerDefs g d) (pad x) a i := by
    intro a
    induction a with
    | zero => intro i; rfl
    | succ a ih =>
      intro i
      simp only [Effects.iter,Effects.step,lowerDefs,h]
      exact renamed _ _ _ _ _ _ ih
  exact renamed _ _ _ _ _ _ (e k)

-- A whole, alias-preserving substitution of the inputs. Its image need
-- not be the rectangle obtained by looking at one parameter at a time.
def tied (x : Env 1) : Env 2 := fun _ => x 0
theorem aliasMatters :
    (∀ x, first (tied x) = second (tied x)) ∧ ¬ invariantFits first second := by
  refine ⟨fun _ => rfl,?_⟩
  rw [invariantExact]
  exact fun e => Bool.false_ne_true (congrFun e (single 1))
end Dep
