import Foundations.Defaults.Resolve
namespace LocalDefaults
open Param

-- Focus on one residual type variable, holding the rest fixed. Include
-- inherited members and repeated evidence, in context order.
def context (d : DB) (gs : List Goal) (i : Nat) : List Ty :=
  (needs d gs).flatMap fun
    | .missing => []
    | .ask j c => if j = i then d.members c else []

variable {d : DB} {p : Plan} {gs : List Goal} {i : Nat}

theorem allConsume (ok : accept d p gs = true) (hidden : p.keep i = false) :
    ∀ t ∈ context d gs i, Consumer.consumes t = true := by
  intro t h
  obtain ⟨x,m,u⟩ := List.mem_flatMap.mp h
  have s := (Bool.and_eq_true_iff.mp (List.all_eq_true.mp ok x m)).2
  cases x with
  | missing => cases s
  | ask j c =>
    by_cases e : j = i
    · subst j
      simp [safe,hidden] at s
      exact s t (by simpa using u)
    · simp [e] at u

-- Arbitrary source helpers, including the bodies of uniform wrapper
-- instances. All exposed evidence on this variable comes from resolution.
theorem privateOps (ok : accept d p gs = true) (hidden : p.keep i = false)
    (f : Env A (context d gs i)) (g : Env B (context d gs i)) :
    EnvRel .exact (@never A B) f g := by
  have mem : ∀ {Γ t}, Ref Γ t → t ∈ Γ := by
    intro Γ t r
    induction r with
    | z => exact List.mem_cons_self ..
    | s _ ih => exact List.mem_cons_of_mem _ ih
  intro t r
  exact Consumer.anyInstance t (allConsume ok hidden t (mem r)) _ _

-- Extra closed-over values may be used provided they are related.
-- Compare executions at every recursion bound, even for function results.
theorem invisible (ok : accept d p gs = true) (hidden : p.keep i = false)
    (f : Env A (context d gs i)) (g : Env B (context d gs i))
    {t s : Ty} {x : Val A s} {y : Val B s} (r : Rel .exact (@never A B) s x y)
    (e : Tm (s :: context d gs i) t) (dev : Bool) (n : Nat) :
    Sim .exact (Rel .exact (@never A B) t)
      (eval dev n (push f x) e) (eval dev n (push g y) e) :=
  fundamental e dev (.inl rfl) (extend (privateOps ok hidden f g) r)

theorem box (ok : accept d p gs = true) (hidden : p.keep i = false)
    (e : Tm (.vec .hole :: context d gs i) .text) (dev : Bool) (n : Nat)
    (f : Env A (context d gs i)) (g : Env Unit (context d gs i)) :
    eval dev n (push (a:=.vec .hole) f []) e =
      eval dev n (push (a:=.vec .hole) g []) e :=
  exactEq (invisible ok hidden f g (s:=.vec .hole) (x:=[]) (y:=[]) Bridge.Each.nil e dev n)

-- A typed instance body may itself create a method which is passed on
-- to a separately written client. Evaluation of the body is shared.
theorem imported (ok : accept d p gs = true) (hidden : p.keep i = false)
    (inst : Tm (context d gs i) s) (client : Tm [s] .text)
    (f : Env A (context d gs i)) (g : Env Unit (context d gs i)) (dev : Bool) (n : Nat) :
    seqR (eval dev n f inst) (fun v => eval dev n (push (nilEnv A) v) client) =
    seqR (eval dev n g inst) (fun v => eval dev n (push (nilEnv Unit) v) client) := by
  have h := fundamental inst dev (n:=n) (k:=n) (.inl rfl) (privateOps ok hidden f g)
  apply exactEq
  apply seqSim h
  intro x y r
  have empty : EnvRel .exact (@never A Unit) (nilEnv A) (nilEnv Unit) :=
    fun j => nomatch j
  exact fundamental client dev (.inl rfl) (extend empty r)

-- Apply single-slot invariance successively. This requires that every
-- intermediate legal instantiation also has the parametricity property.
def swap (a : Assignment) (k : Nat → LocalDefaults.Kind) (i : Nat) : Assignment :=
  fun j => if j = i then .witness (k i) else a j

theorem swapLegal (ok : accept d p gs = true) (h : p.keep i = false)
    {a : Assignment} (good : admits d a gs) : admits d (swap a p.kind i) gs := by
  apply List.all_eq_true.mpr
  intro x m
  have old := List.all_eq_true.mp good x m
  cases x with
  | missing => cases old
  | ask j c =>
    by_cases same : j = i
    · subst j
      have q := (Bool.and_eq_true_iff.mp (List.all_eq_true.mp ok _ m)).1
      simpa [available,h,holds,swap] using q
    · simpa [holds,swap,same] using old

theorem many (ok : accept d p gs = true) (obs : Assignment → X)
    (one : ∀ a, admits d a gs → ∀ i, p.keep i = false → obs a = obs (swap a p.kind i))
    (a : Assignment) (good : admits d a gs) (xs : List Nat)
    (h : ∀ j ∈ xs, p.keep j = false) :
    obs a = obs (xs.foldl (fun b i => swap b p.kind i) a) := by
  induction xs generalizing a with
  | nil => rfl
  | cons i xs ih =>
    have hi := h i (by simp)
    exact (one a good i hi).trans
      (ih _ (swapLegal ok hi good) fun j m => h j (by simp [m]))
end LocalDefaults
