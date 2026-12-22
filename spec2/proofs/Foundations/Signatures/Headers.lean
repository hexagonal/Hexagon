import Foundations.Signatures.Types
namespace Short

-- One independent parameter per free spelling in the value signature.
-- Lists are finite. The implementation keeps first occurrences.
def distinct [DecidableEq α] : List α → List α
  | [] => []
  | x :: xs => x :: (distinct xs).filter (· != x)

@[simp] theorem memDistinct [DecidableEq α] (x : α) (xs : List α) :
    x ∈ distinct xs ↔ x ∈ xs := by
  induction xs with
  | nil => simp [distinct]
  | cons a xs ih =>
    simp [distinct,ih]
    by_cases h : x = a <;> simp [h]

theorem nodup [DecidableEq α] (xs : List α) : (distinct xs).Nodup := by
  induction xs with
  | nil => exact .nil
  | cons a xs ih => exact List.nodup_cons.mpr ⟨by simp, ih.filter _⟩

structure Want where
  target : Ty .value
  op : String
  deriving Repr, DecidableEq

structure Header where
  args : Ty .tail
  result : Ty .value
  wants : List Want
  deriving Repr, DecidableEq

def face (h : Header) := names h.args ++ names h.result
def mentioned (h : Header) := h.wants.flatMap fun w => names w.target
def keys (fixed : List Key) (h : Header) :=
  distinct ((face h).filter fun k => decide (k ∉ fixed))

def coherent (xs : List Key) :=
  xs.all fun a => xs.all fun b => decide (a.2 = b.2 → a.1 = b.1)

theorem sameKind (h : coherent xs = true) (m : x ∈ xs) (n : y ∈ xs)
    (e : x.2 = y.2) : x = y :=
  Prod.ext (of_decide_eq_true (List.all_eq_true.mp (List.all_eq_true.mp h x m) y n) e) e

def ordinaryArgs : Ty .tail → Bool
  | .stop => true
  | .cons _ rest => ordinaryArgs rest
  | .var .. => false

def productOrVar : Ty .value → Bool
  | .var .. | .tuple .. | .record .. => true
  | _ => false

-- Variable binding and kind checks, applied to well-formed types.
-- Fixed entries are the variables already bound in an enclosing signature.
def bound (fixed : List Key) (h : Header) :=
  ordinaryArgs h.args && h.wants.all (fun w => productOrVar w.target) &&
  coherent (fixed ++ face h) &&
  (mentioned h).all fun k => decide (k ∈ fixed ++ face h)

@[simp] theorem keyMem (fixed : List Key) (h : Header) (k : Key) :
    k ∈ keys fixed h ↔ k ∈ face h ∧ k ∉ fixed := by simp [keys]

theorem complete (ok : bound fixed h = true) (w : Want) (m : w ∈ h.wants)
    (k : Key) (u : k ∈ names w.target) : k ∈ fixed ++ face h := by
  have t := (Bool.and_eq_true_iff.mp ok).2
  exact of_decide_eq_true (List.all_eq_true.mp t k (List.mem_flatMap.mpr ⟨w,m,u⟩))

-- A type-level binder list is correct iff it binds every independent
-- variable once, including those not mentioned in a requirement.
structure Explicit (fixed : List Key) (h : Header) (ks : List Key) : Prop where
  once : ks.Nodup
  exactNames : ∀ k, k ∈ ks ↔ k ∈ face h ∧ k ∉ fixed

theorem expand (fixed : List Key) (h : Header) : Explicit fixed h (keys fixed h) :=
  ⟨nodup _,keyMem fixed h⟩

theorem uniqueBinders (ok : Explicit fixed h ks) :
    ks.Perm (keys fixed h) := by
  apply (List.perm_ext_iff_of_nodup ok.once (expand fixed h).once).mpr
  intro k
  rw [ok.exactNames, keyMem]

-- An explicit binder list distinguishes a from ...r, without specifying
-- record vs tuple. Show the use sites determine even that missing bit.
def marker (k : Key) : Bool × String := (decide (k.1 ≠ .value),k.2)

theorem markerUnique (ok : bound fixed h = true) {x y : Key}
    (mx : x ∈ keys fixed h) (my : y ∈ keys fixed h)
    (e : marker x = marker y) : x = y := by
  have c := (Bool.and_eq_true_iff.mp (Bool.and_eq_true_iff.mp ok).1).2
  exact sameKind c (List.mem_append_right _ ((keyMem ..).mp mx).1)
    (List.mem_append_right _ ((keyMem ..).mp my).1) (congrArg (fun z : Bool × String => z.2) e)

def targets (e : Env) (h : Header) : List (Ground × String) :=
  h.wants.map fun w => (inst (k:=.value) e w.target,w.op)
def fits (e : Env) (h : Header) := legal e h.args ∧ legal e h.result
def permits (policy : Ground → String → Prop) (e : Env) (h : Header) :=
  fits e h ∧ ∀ w ∈ h.wants, legal e w.target ∧ policy (inst e w.target) w.op

-- Interface equality of concrete arguments and result. No appeal to a
-- function body, to evidence search or to the order in which goals arose.
def sameFace (x y : Env) (h : Header) :=
  inst x h.args = inst y h.args ∧ inst x h.result = inst y h.result

theorem determined {fixed : List Key} {x y : Env} {h : Header}
    (outer : agree x y fixed) (hx : fits x h) (hy : fits y h) (e : sameFace x y h) :
    agree x y (fixed ++ face h) := by
  exact (splitNames ..).mpr ⟨outer,(splitNames ..).mpr
    ⟨recover _ x y hx.1 hy.1 e.1,recover _ x y hx.2 hy.2 e.2⟩⟩

theorem whole {fixed : List Key} {x y : Env} {h : Header}
    (ok : bound fixed h = true) (outer : agree x y fixed) (hx : fits x h) (hy : fits y h)
    (e : sameFace x y h) (policy : Ground → String → Prop) :
    targets x h = targets y h ∧ (permits policy x h ↔ permits policy y h) := by
  have same := determined outer hx hy e
  have step (w : Want) (m : w ∈ h.wants) :=
    transfer w.target x y (fun k u => same k (complete ok w m k u))
  constructor
  · exact List.map_congr_left fun w m =>
      congrArg (fun z : Ground => (z,w.op)) (step w m).1
  · constructor
    · intro h1
      refine ⟨hy,fun w m => ⟨(step w m).2.mp (h1.2 w m).1,?_⟩⟩
      rw [← (step w m).1]; exact (h1.2 w m).2
    · intro h2
      refine ⟨hx,fun w m => ⟨(step w m).2.mpr (h2.2 w m).1,?_⟩⟩
      rw [(step w m).1]; exact (h2.2 w m).2

-- Specialisation of a scheme may change only the listed variables.
def instanceOf (base : Env) (ks : List Key) (p : Ground → String → Prop)
    (h : Header) (args : List Ground) (res : Ground) (goals : List (Ground × String)) :=
  ∃ e : Env, (∀ i, i ∉ ks → e i = base i) ∧ permits p e h ∧
    inst e h.args = args ∧ inst e h.result = res ∧ targets e h = goals

theorem exactInstances (ok : Explicit fixed h ks) (base : Env) (p : Ground → String → Prop)
    (a : List Ground) (r : Ground) (g : List (Ground × String)) :
    instanceOf base ks p h a r g ↔ instanceOf base (keys fixed h) p h a r g := by
  unfold instanceOf
  simp only [(uniqueBinders ok).mem_iff]

-- Recovering the binders is independent of the order and number of
-- requirements. They still have to be checked for eligibility.
theorem stable (fixed : List Key) (h : Header) (ws : List Want) :
    keys fixed {h with wants := ws} = keys fixed h := rfl
end Short
