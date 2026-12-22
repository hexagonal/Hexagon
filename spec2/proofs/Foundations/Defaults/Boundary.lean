import Foundations.Defaults.Visibility
import Foundations.Defaults.Sharing
import Foundations.Defaults.Determine
namespace LocalDefaults
open Param

-- Post-unification boundary, with each equivalence class given one id.
-- An open relation must be represented explicitly. It cannot disappear
-- just because one of its endpoints has been hidden.
structure Scope where
  roots : List Nat
  deps : List Determine.Rule
  kind : Nat → Kind
  later : List Nat := []
  arithmetic : List Nat := []
def known (s : Scope) := Determine.close s.roots s.deps
def plan (s : Scope) : Plan := ⟨fun i => decide (i ∈ known s),s.kind⟩

-- All remaining dependency equations must be exportable. Solved concrete
-- applications, e.g. Item(Vector(x)), have already been reduced.
def forwardOnly (s : Scope) :=
  s.deps.all fun r => Determine.ready (known s) r
def ready (s : Scope) := s.later.isEmpty && s.arithmetic.isEmpty && forwardOnly s
def finish (s : Scope) (d : DB) (gs : List Goal) :=
  if ready s && accept d (plan s) gs then some (publish (plan s) gs) else none

theorem publicFixed (s : Scope) (i : Nat) (mem : i ∈ s.roots) :
    fill (plan s) i = .var i := by
  have m : i ∈ known s := (Determine.closure s.roots s.deps).1 mem
  simp [fill,plan,m]

theorem determinedFixed (s : Scope) {r : Determine.Rule} (m : r ∈ s.deps)
    (h : ∀ i ∈ r.1, i ∈ known s) : fill (plan s) r.2 = .var r.2 := by
  have u : r.2 ∈ known s := (Determine.closure s.roots s.deps).2.1 r m h
  simp [fill,plan,u]

theorem protects (s : Scope) (ok : forwardOnly s = true) (r : Determine.Rule) (m : r ∈ s.deps) :
    ∀ i ∈ r.2 :: r.1, (plan s).keep i = true := by
  have q : ∀ i ∈ r.1, i ∈ known s := by
    simpa [Determine.ready] using List.all_eq_true.mp ok r m
  intro i hi
  simp only [plan,decide_eq_true_eq]
  rcases List.mem_cons.mp hi with e | h
  · subst i
    exact (Determine.closure s.roots s.deps).2.1 r m q
  · exact q _ h

-- Each extra condition (family equation, lacks check, etc.) depends only
-- on protected variables. Free local row exclusions hold on the empty row.
def respects (p : Plan) (law : Assignment → Prop) :=
  ∀ a b, (∀ i, p.keep i = true → b i = a i) → (law a ↔ law b)

theorem families (s : Scope) (ok : forwardOnly s = true)
    (F : Determine.Rule → List Atom → Atom) :
    respects (plan s) (fun a => ∀ r ∈ s.deps, F r (r.1.map a) = a r.2) := by
  intro a b agree
  have e (r : Determine.Rule) (h : r ∈ s.deps) :
      (F r (r.1.map a) = a r.2) ↔ (F r (r.1.map b) = b r.2) := by
    have q := protects s ok r h
    have inputs : r.1.map b = r.1.map a :=
      List.map_congr_left fun i m => agree i (q _ (List.mem_cons_of_mem _ m))
    rw [inputs,agree r.2 (q _ (by simp))]
  exact ⟨fun h r m => (e r m).mp (h r m), fun h r m => (e r m).mpr (h r m)⟩

-- Compute the actual set of callers with every retained projection equation.
theorem interface {s : Scope} {d : DB} {gs out : List Goal}
    (ok : finish s d gs = some out) (a : Assignment) (F : Determine.Rule → List Atom → Atom) :
    let legal := fun (b : Assignment) => ∀ r ∈ s.deps, F r (r.1.map b) = b r.2
    (legal a ∧ admits d a out) ↔ ∃ b, (∀ i, (plan s).keep i = true → b i = a i) ∧
        legal b ∧ admits d b gs := by
  unfold finish at ok
  split at ok
  · next yes =>
      cases ok
      have h := Bool.and_eq_true_iff.mp yes
      have proj := families s (Bool.and_eq_true_iff.mp h.1).2 F
      dsimp only
      rw [exactCallers d (plan s) gs h.2]
      constructor
      · rintro ⟨la,b,m,ok⟩
        exact ⟨b,m,(proj a b m).mp la,ok⟩
      · rintro ⟨b,m,lb,ok⟩
        exact ⟨(proj a b m).mpr lb,b,m,ok⟩
  · contradiction

theorem orderIndependent (s t : Scope) (roots : ∀ i, i ∈ s.roots ↔ i ∈ t.roots)
    (deps : ∀ r, r ∈ s.deps ↔ r ∈ t.deps) (k : s.kind = t.kind) : plan s = plan t := by
  have eq : (plan s).keep = (plan t).keep := by
    funext i
    simp only [plan]
    apply Bool.eq_iff_iff.mpr; rw [decide_eq_true_eq, decide_eq_true_eq]; exact Determine.independent roots deps i
  change Plan.mk (plan s).keep s.kind = Plan.mk (plan t).keep t.kind
  rw [eq,k]

-- Local inference state. The owner of a shared variable must see all uses
-- before it can become a default candidate. Mutable and captured slots
-- never generalise at the current binding.
inductive Stage | scheme | shared | outer deriving DecidableEq, Repr
def stage (localVar immutable finished constrained : Bool) (t : Ty) : Stage :=
  if !localVar then .outer
  else if immutable && (finished || (!constrained && Sharing.variance true t)) then .scheme
  else .shared

-- A marker still counts as evidence here, even if it contributes no
-- operations to the semantic context. Extra obligations include arithmetic.
def needsEvidence (d : DB) (gs : List Goal) (i : Nat) : Bool :=
  (needs d gs).any fun
    | .ask j _ => j == i
    | .missing => false

def evaluated (d : DB) (gs : List Goal) (i : Nat) (extra : Bool) (t : Ty) :=
  stage true true false (extra || needsEvidence d gs i) t

theorem requiredShared (d : DB) (gs : List Goal) (i : Nat) (c : Cap)
    (h : Leaf.ask i c ∈ needs d gs) (extra : Bool) (t : Ty) :
    evaluated d gs i extra t = .shared := by
  have ev : needsEvidence d gs i = true := List.any_eq_true.mpr ⟨_,h,by simp⟩
  simp [evaluated,ev,stage]

theorem constrainedShared (t : Ty) : stage true true false true t = .shared := rfl
theorem mayShare (t : Ty) (ok : stage true true false false t = .scheme) (A B : Type) :
    ∃ views : Val Empty t → Val A t × Val B t, ∀ (e : Tm [] t) dev n,
      let r := Sharing.runAt e dev n Empty
      let xy := Free.mapR views r
      events xy = events r ∧
      Sim .exact (Rel .exact (@Eq A) t) (Free.mapR Prod.fst xy) (Sharing.runAt e dev n A) ∧
      Sim .exact (Rel .exact (@Eq B) t) (Free.mapR Prod.snd xy) (Sharing.runAt e dev n B) := by
  simp [stage] at ok
  exact Sharing.share t ok A B

-- A genuinely eligible evaluated binding is positive and has no
-- resolved evidence mentioning the generalised variable, even indirectly.
theorem eligibility {d : DB} {gs : List Goal} {i : Nat} {extra : Bool} {t : Ty}
    (ok : evaluated d gs i extra t = .scheme) :
    extra = false ∧ Sharing.variance true t = true ∧ ∀ c, Leaf.ask i c ∉ needs d gs := by
  have bad (c : Cap) (h : Leaf.ask i c ∈ needs d gs) : False := by
    rw [requiredShared d gs i c h extra t] at ok
    cases ok
  simp [evaluated,stage] at ok
  exact ⟨ok.1,ok.2.2,bad⟩

theorem waitUses (s : Scope) (d : DB) (gs : List Goal) (i : Nat) (m : i ∈ s.later) :
    finish s d gs = none := by
  have ne : s.later ≠ [] := fun e => by simp [e] at m
  simp [finish,ready,ne]

-- A toy associated type: the constraint has no operations. A hidden
-- receiver is still capable of determining a public type.
def family : Atom → Atom
  | .witness .value => .fixed "Bool"
  | _ => .fixed "String"

theorem guessLosesCaller :
    (∃ receiver, family receiver = .fixed "String") ∧
      family (.witness .value) ≠ .fixed "String" :=
  ⟨⟨.fixed "Other",rfl⟩,by decide⟩

-- A second danger: a fixed receiver whose output is picked up by evidence.
-- The output must follow the receiver, even if the output never occurs
-- directly in the function's argument/result type.
def projection (rs : List Nat) : Scope := ⟨rs,[([0],1)],fun _ => .value,[],[]⟩
#guard forwardOnly (projection [0])
#guard (plan (projection [0])).keep 1
#guard !forwardOnly (projection [1])
#guard !forwardOnly (projection [])
#guard !forwardOnly {projection [] with deps := [([0],1),([1],0)]}
#guard forwardOnly {projection [0] with deps := [([1],2),([0],1)]}
#guard stage true true true true (.arr .hole .hole) == .scheme
#guard stage true true false false (.opt .hole) == .scheme
#guard stage true true false true (.opt .hole) == .shared
#guard stage true true false false (.arr .hole .hole) == .shared
#guard stage false true true false .hole == .outer
#guard stage true false true false .hole == .shared
end LocalDefaults
