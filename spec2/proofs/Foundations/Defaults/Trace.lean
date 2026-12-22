import Foundations.Defaults.Bridge
namespace Param
-- World and debug output events. Handlers see declaration and payload.
inductive Event | write (msg : String) | diagnostic (msg : String) deriving DecidableEq, Repr
inductive Kind | expected | fault deriving DecidableEq, Repr
structure Error where
  kind : Kind
  decl : Nat
  payload : String
  deriving DecidableEq, Repr

-- A finite observation. 'more' means an unfolding limit, never a Hexagon fault.
inductive Run (A : Type) where
  | ret (a : A)
  | fail (e : Error)
  | more
  | emit (event : Event) (next : Run A)
  deriving Repr, DecidableEq

def seqR (x : Run A) (k : A → Run B) : Run B :=
  match x with
  | .ret a => k a
  | .fail e => .fail e
  | .more => .more
  | .emit e n => .emit e (seqR n k)

def handle (x : Run A) (kind : Kind) (decl : Nat) (k : String → Run A) : Run A :=
  match x with
  | .ret a => .ret a
  | .fail e => if e.kind == kind && e.decl == decl then k e.payload else .fail e
  | .more => .more
  | .emit e n => .emit e (handle n kind decl k)

inductive Mode | exact | growth
inductive Sim (m : Mode) (R : A → B → Prop) : Run A → Run B → Prop
  | ret : R a b → Sim m R (.ret a) (.ret b)
  | fail : Sim m R (.fail e) (.fail e)
  | more : Sim m R .more .more
  | emit : Sim m R x y → Sim m R (.emit e x) (.emit e y)
  | extend : m = .growth → Sim m R .more y

theorem seqSim {m : Mode} {R : A → B → Prop} {S : C → D → Prop}
    {x : Run A} {y : Run B} (h : Sim m R x y)
    {f : A → Run C} {g : B → Run D}
    (k : ∀ a b, R a b → Sim m S (f a) (g b)) :
    Sim m S (seqR x f) (seqR y g) := by
  induction h with
  | ret p => exact k _ _ p
  | fail => exact .fail
  | more => exact .more
  | emit _ ih => exact .emit ih
  | extend e => exact .extend e

theorem handleSim {m : Mode} {R : A → B → Prop}
    {x : Run A} {y : Run B} (h : Sim m R x y) (kind : Kind) (decl : Nat)
    {f : String → Run A} {g : String → Run B}
    (k : ∀ s, Sim m R (f s) (g s)) :
    Sim m R (handle x kind decl f) (handle y kind decl g) := by
  induction h with
  | ret p => exact .ret p
  | fail => simp only [handle]; split <;> first | exact .fail | exact k _
  | more => exact .more
  | emit _ ih => exact .emit ih
  | extend e => exact .extend e

theorem exactEq {x y : Run A} (h : Sim .exact Eq x y) : x = y := by
  induction h with
  | ret p => rw [p]
  | emit _ ih => rw [ih]
  | extend e => contradiction
  | _ => rfl

def openEnd : Run A → Bool
  | .more => true
  | .emit _ n => openEnd n
  | _ => false

def events : Run A → List Event
  | .emit e n => e :: events n
  | _ => []

theorem growthStable {x y : Run A} (h : Sim .growth Eq x y)
    (done : openEnd x = false) : x = y := by
  induction h with
  | ret p => rw [p]
  | fail => rfl
  | emit _ ih => rw [ih done]
  | _ => contradiction

theorem growthPrefix {R : A → B → Prop} {x : Run A} {y : Run B}
    (h : Sim .growth R x y) : ∃ zs, events y = events x ++ zs := by
  induction h with
  | emit _ ih =>
    obtain ⟨zs,hz⟩ := ih
    exact ⟨zs, by simp [events,hz]⟩
  | _ => exact ⟨_,rfl⟩

def divergent (f : Nat → Run A) := ∀ n, openEnd (f n) = true

-- If every finite experiment agrees, termination status and all logged
-- events agree even when neither computation ever finishes.
theorem finiteObs {R : A → B → Prop} {x : Run A} {y : Run B}
    (h : Sim .exact R x y) : openEnd x = openEnd y ∧ events x = events y := by
  induction h with
  | emit _ ih => simp [openEnd,events,ih]
  | extend e => contradiction
  | _ => exact ⟨rfl,rfl⟩

theorem divergence {R : A → B → Prop} {f : Nat → Run A} {g : Nat → Run B}
    (h : ∀ n, Sim .exact R (f n) (g n)) : divergent f ↔ divergent g := by
  simp only [divergent, (finiteObs (h _)).1]
end Param
