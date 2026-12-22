import Foundations.Defaults.Consumer
namespace LocalDefaults
open Param
inductive Kind | value | row | tail deriving DecidableEq, Repr
inductive Atom | witness (k : Kind) | fixed (name : String) deriving DecidableEq, Repr
inductive Subject
  | var (i : Nat)
  | atom (a : Atom)
  | wrap (head : String) (arg : Subject)
  | join (label : String) (l r : Subject)
  deriving DecidableEq, Repr
abbrev Cap := String
abbrev Goal := Subject × Cap
inductive Leaf | missing | ask (i : Nat) (c : Cap) deriving DecidableEq, Repr

-- Class declarations are flattened, including all inherited operations.
-- A nominal instance is uniform in its argument. None means no instance.
structure DB where
  members : Cap → List Ty
  atom : Atom → Cap → Bool
  wrap : String → Cap → Option (List Cap)
  structural : Cap → Bool

def resolve (d : DB) : Subject → Cap → List Leaf
  | .var i, c => [.ask i c]
  | .atom a, c => if d.atom a c then [] else [.missing]
  | .wrap h t, c => match d.wrap h c with
    | none => [.missing]
    | some cs => cs.flatMap (resolve d t)
  | .join _ l r, c => if d.structural c then resolve d l c ++ resolve d r c else [.missing]

def needs (d : DB) (gs : List Goal) := gs.flatMap fun (t,c) => resolve d t c
def sub (f : Nat → Subject) : Subject → Subject
  | .var i => f i
  | .atom a => .atom a
  | .wrap h t => .wrap h (sub f t)
  | .join n l r => .join n (sub f l) (sub f r)

def edit (f : Nat → Subject) (gs : List Goal) : List Goal :=
  gs.map fun (t,c) => (sub f t,c)
def expand (d : DB) (f : Nat → Subject) : Leaf → List Leaf
  | .missing => [.missing]
  | .ask i c => resolve d (f i) c

theorem substitution (d : DB) (f : Nat → Subject) (t : Subject) (c : Cap) :
    resolve d (sub f t) c = (resolve d t c).flatMap (expand d f) := by
  induction t generalizing c with
  | var => simp [sub,resolve,expand]
  | atom a => simp only [sub,resolve]; split <;> rfl
  | join n l r il ir => simp only [sub,resolve]; split <;> simp [il,ir,expand]
  | wrap h t ih =>
    simp only [sub,resolve]
    cases d.wrap h c with
    | none => rfl
    | some cs => simp [List.flatMap_assoc,funext ih]

theorem allSub (d : DB) (f : Nat → Subject) (gs : List Goal) :
    needs d (edit f gs) = (needs d gs).flatMap (expand d f) := by
  induction gs with
  | nil => rfl
  | cons g gs ih =>
    change needs d ((sub f g.1,g.2) :: edit f gs) = _
    unfold needs at *
    simp only [List.flatMap_cons,List.flatMap_append,ih,substitution]

structure Plan where
  keep : Nat → Bool
  kind : Nat → Kind

def fill (p : Plan) (i : Nat) := if p.keep i then Subject.var i else .atom (.witness (p.kind i))
def publish (p : Plan) := edit (fill p)
def available (d : DB) (p : Plan) : Leaf → Bool
  | .missing => false
  | .ask i c => p.keep i || d.atom (.witness (p.kind i)) c
def safe (d : DB) (p : Plan) : Leaf → Bool
  | .missing => false
  | .ask i c => p.keep i || (d.members c).all Consumer.consumes

def accept (d : DB) (p : Plan) (gs : List Goal) :=
  (needs d gs).all (fun x => available d p x && safe d p x)

-- For accepted declarations this is literally a filter on the residual
-- obligations. The syntax exported to clients is still the whole goal.
def kept (p : Plan) : Leaf → Bool
  | .missing => true
  | .ask i _ => p.keep i

theorem residual (d : DB) (p : Plan) (gs : List Goal) (ok : accept d p gs = true) :
    needs d (publish p gs) = (needs d gs).filter (kept p) := by
  rw [publish,allSub]
  unfold accept at ok
  generalize needs d gs = xs at *
  induction xs with
  | nil => rfl
  | cons x xs ih =>
    simp only [List.all_cons,Bool.and_eq_true] at ok
    rw [List.flatMap_cons,ih ok.2,List.filter_cons]
    have h := ok.1.1
    cases x with
    | missing => cases h
    | ask i c =>
      cases e : p.keep i <;> simp [available,e] at h <;>
        simp [expand,kept,fill,e,resolve,h]

-- A caller supplies capabilities for the remaining variables. The equivalence
-- is existential projection, even when the same variable occurs many times.
abbrev Assignment := Nat → Atom
def holds (d : DB) (a : Assignment) : Leaf → Bool
  | .missing => false
  | .ask i c => d.atom (a i) c
def admits (d : DB) (a : Assignment) (gs : List Goal) :=
  (needs d gs).all (holds d a) = true

theorem exactCallers (d : DB) (p : Plan) (gs : List Goal) (ok : accept d p gs = true)
    (a : Assignment) :
    admits d a (publish p gs) ↔ ∃ b, (∀ i, p.keep i = true → b i = a i) ∧ admits d b gs := by
  unfold admits
  rw [residual d p gs ok,List.all_eq_true]
  constructor
  · intro h
    refine ⟨fun i => if p.keep i then a i else .witness (p.kind i), by intro i h; simp [h], ?_⟩
    rw [List.all_eq_true]
    intro x m
    have ha := (Bool.and_eq_true_iff.mp (List.all_eq_true.mp ok x m)).1
    cases x with
    | missing => cases ha
    | ask i c =>
      cases e : p.keep i
      · simpa [holds,e] using (show d.atom (.witness (p.kind i)) c = true by
          simpa [available,e] using ha)
      · simpa [holds,e] using h _ (List.mem_filter.mpr ⟨m,e⟩)
  · rintro ⟨b,ag,h⟩ x m
    obtain ⟨m,k⟩ := List.mem_filter.mp m
    have z := List.all_eq_true.mp h _ m
    cases x with
    | missing => exact z
    | ask i c => simpa [holds,ag i k] using z

theorem stable (p : Plan) (gs : List Goal) :
    publish p (publish p gs) = publish p gs := by
  have e (t : Subject) : sub (fill p) (sub (fill p) t) = sub (fill p) t := by
    induction t with
    | var i => cases h : p.keep i <;> simp [sub,fill,h]
    | _ => simp_all [sub]
  simp [publish,edit,List.map_map,Function.comp_def,e]
end LocalDefaults
