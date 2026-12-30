import Callbacks.Owners
namespace CallStudy
namespace ShapeChange
open Spine Spine.Plan Visible
-- Chain with one shared numeric leaf. Each step is instantiated a -> a,
-- Vector(a) -> a, a -> Vector(a), etc. It is already shape-checked.
-- An element inside a completed container receives a stored view.
-- An extracted value can instead use a scalar conversion.
structure Path where
  prior : List Bool
  output : Bool
  deriving Repr
def through : List Bool → Plan → Plan
  | [],p => p
  | s :: rest,p => through rest (same s p)
def consume (w : Path) (p : Plan) (t : T) :=
  useAt w.output (through w.prior p) (some t)

theorem preserve (xs p) : through xs p = p := by
  induction xs generalizing p <;> simp_all [through,samePlan]

theorem fixed (w : Path) (x t : T) :
    consume w (ready (some x)) t = some t ↔ fits w.output x t := by
  simp [consume,preserve,useAt,checkOk]
theorem fresh (w : Path) (f : Option T → Option T) (t : T) :
    consume w (wait f) t = f (some t) := by simp [consume,preserve,useAt]

-- A position shared by the environment contributes one candidate, checked
-- against every actual use. In this fragment each request is a terminal
-- consumer of a unary chain. A naked request has an empty path.
abbrev Ask := Path × T
def respects (rs : List Ask) (x : T) :=
  ∀ r ∈ rs, fits r.1.output x r.2
instance (rs x) : Decidable (respects rs x) := by unfold respects; infer_instance
def valid (rs : List Ask) (x : T) :=
  (∃ r ∈ rs, r.2 = x) ∧ ∀ r ∈ rs, consume r.1 (ready (some x)) r.2 = some r.2
def select (rs : List Ask) : Option T := do
  let x ← (rs.map Prod.snd).min?
  if respects rs x then some x else none

theorem exact (rs x) : select rs = some x ↔ valid rs x := by
  simp only [select,bind,Option.bind_eq_some_iff,List.min?_eq_some_iff,
    List.mem_map,valid,fixed]
  constructor
  · rintro ⟨a,⟨e,_⟩,k⟩
    split at k
    · cases k; exact ⟨e,by assumption⟩
    · contradiction
  · rintro ⟨e,m⟩
    have k : respects rs x := m
    refine ⟨x,⟨e,?_⟩,ite_eq_left k⟩
    rintro _ ⟨r,h,rfl⟩; exact (m r h).1

theorem order {rs ss : List Ask} (h : ∀ r, r ∈ rs ↔ r ∈ ss) : select rs = select ss := by
  apply Option.ext
  intro x
  simp only [exact,valid,h]

theorem only {rs x y} (a : valid rs x) (b : valid rs y) : x = y :=
  Option.some.inj (((exact ..).mpr a).symm.trans ((exact ..).mpr b))

def unpack : Path := ⟨[true],false⟩
def wrap : Path := ⟨[false],true⟩
def direct : Path := ⟨[],false⟩
#guard select [(unpack,2),(unpack,3)] == some 2
#guard select [(unpack,3),(unpack,2)] == some 2
#guard select [(direct,2),(wrap,3)] == none
#guard select [(wrap,3),(direct,2),(direct,1)] == some 1
#guard consume wrap (ready (some 2)) 3 == none
#guard consume unpack (ready (some 2)) 3 == some 3
#guard consume wrap (wait (body ⟨2,[]⟩)) 3 == some 3

-- A repeated variable in a result must match both exact positions of
-- the required stored tuple, even if a view at each leaf could work.
def pair (a b : Shape) := Shape.app (.app (.atom 44) a) b
def duplicated (x y : Nat) : Equations :=
  [(pair (.hole 0) (.hole 0), pair (.atom x) (.atom y))]
theorem duplicate (x y : Nat) : (∃ σ, solves σ (duplicated x y)) ↔ x = y := by
  simp [duplicated,pair,solves,act]
  exact ⟨fun ⟨ρ,a,b⟩ => Shape.atom.inj (a.symm.trans b),fun e => ⟨fun _ => .atom x,rfl,by rw [e]⟩⟩
#guard Signals.link (duplicated 1 3) (.hole 0) (.atom 1) == none
#guard Signals.link (duplicated 1 1) (.hole 0) (.atom 1) == some true
-- Allowing one invented earlier conversion could only increase coverage
-- on the Dec -> Rat stored edge in this built-in universe.
theorem earlier : ∀ (first last : Bool) (x t : T),
    ((∃ mid, fits first x mid ∧ fits last mid t) ∧ ¬ fits last x t) ↔
    (first = false ∧ last = true ∧ x = 2 ∧ t = 3) := by decide

-- At each boundary use only the already instantiated equations. This
-- models unary transmitting signatures, not an arbitrary callback body.
structure Frame where
  eqs : Equations
  input : Shape
  result : Shape
def follows : List Frame → Bool
  | [] => true
  | f::fs => (Signals.link f.eqs f.input f.result == some true) && follows fs

theorem allLinks (fs : List Frame) :
    follows fs = true ↔ ∀ f ∈ fs, Signals.necessary f.eqs f.input f.result := by
  induction fs <;> simp [follows,Signals.criterion, *]

-- Restricted to signatures which relay one variable or forward a value
-- by a fresh identity body. For an unrelated signature this operation
-- would need its own producer, so it is outside this fragment.
def travel (s : Bool) : List Frame → Plan → Plan
  | [],p => p
  | f::fs,p =>
    let child := travel s fs p
    match Signals.link f.eqs f.input f.result with
    | some true => same s child
    | some false => forward s child
    | none => ready none

theorem pass {fs : List Frame} (h : follows fs = true) (s p) : travel s fs p = p := by
  induction fs with
  | nil => rfl
  | cons f fs ih =>
    simp only [follows,Bool.and_eq_true,beq_iff_eq] at h
    simp only [travel,h.1,samePlan,ih h.2]

-- The map probe distinguishes every broken link at arbitrary depth.
-- At no destination it is either already rejected or a decimal vector.
def mapped := wait (body ⟨2,[]⟩)
theorem dec (fs : List Frame) :
    useAt true (travel true fs mapped) none = some 2 ∨
    useAt true (travel true fs mapped) none = none := by
  induction fs with
  | nil => left; rfl
  | cons f fs ih =>
    simp only [travel]
    cases Signals.link f.eqs f.input f.result with
    | none => right; rfl
    | some k => cases k <;> simp only [samePlan,useAt] <;> exact ih

theorem probe (fs : List Frame) :
    useAt true (travel true fs mapped) (some 3) = some 3 ↔
      ∀ f ∈ fs, Signals.necessary f.eqs f.input f.result := by
  rw [← allLinks]
  induction fs with
  | nil => exact iff_of_true rfl rfl
  | cons f fs ih =>
    simp only [travel,follows]
    cases Signals.link f.eqs f.input f.result with
    | none => simp [useAt]
    | some k =>
      cases k
      · rw [finished,bound]
        rcases dec fs with h | h <;> rw [h] <;> simp [check,fits,Friendly.view] <;> decide
      · simpa only [samePlan,beq_self_eq_true,Bool.true_and] using ih
end ShapeChange
end CallStudy
