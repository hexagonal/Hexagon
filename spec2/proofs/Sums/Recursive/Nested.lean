import Sums.Recursive.Demand
namespace RecStudy

-- The evidence is changed at each step, not the code. Nest is strictly
-- positive, but the recursive child has a different element type.
inductive Nest : Type → Type 1 where
  | item {A : Type} (x : A) : Nest A
  | deeper {A : Type} (v : Nest (A × A)) : Nest A

variable {A : Type}
def together (r : A → A → Bool) (x y : A × A) :=
  r x.1 y.1 && r x.2 y.2
def eqNest {A : Type} (r : A → A → Bool) (x y : Nest A) : Bool :=
  match x,y with
  | .item u, .item v => r u v
  | .deeper u, .deeper v => eqNest (together r) u v
  | _,_ => false
termination_by structural x

def Exact {X : Type u} (r : X → X → Bool) := ∀ x y, r x y = true ↔ x = y
theorem pairExact (r : A → A → Bool) (h : Exact r) : Exact (together r) := by
  rintro ⟨x,y⟩ ⟨u,v⟩
  simp [together,h _ _]
theorem nestExact (r : A → A → Bool) (h : Exact r) (x y : Nest A) :
    eqNest r x y = true ↔ x = y := by
  induction x with
  | item v => cases y <;> simp [eqNest,h _ _]
  | deeper v ih =>
    cases y with
    | item => simp [eqNest]
    | deeper u => rw [eqNest,ih (together r) (pairExact r h) u]; simp

-- Permuting the parameters requires both pieces of evidence even though
-- the direct leaf is only of type A.
inductive Turn : Type → Type → Type 1 where
  | here {A B : Type} (v : A) : Turn A B
  | flip {A B : Type} (x : Turn B A) : Turn A B
variable {B : Type}
def eqTurn {A B : Type} (r : A → A → Bool) (s : B → B → Bool) (x y : Turn A B) : Bool :=
  match x,y with
  | .here u,.here v => r u v
  | .flip u,.flip v => eqTurn s r u v
  | _,_ => false
termination_by structural x

theorem turnExact (r : A → A → Bool) (s : B → B → Bool) (h : Exact r) (g : Exact s)
    (x y : Turn A B) : eqTurn r s x y = true ↔ x = y := by
  induction x with
  | here v => cases y <;> simp [eqTurn,h _ _]
  | flip v ih =>
    cases y with
    | here => simp [eqTurn]
    | flip u => rw [eqTurn,ih s r g h u]; simp
theorem secondRequired (r : A → A → Bool) (s : B → B → Bool) (b c : B) :
    eqTurn r s (.flip (.here b)) (.flip (.here c)) = s b c := rfl

-- A type argument that is only carried around the cycle.
inductive Mark (A : Type) where
  | clear | pass (v : Mark A)
def shape : Mark A → Nat
  | .clear => 0
  | .pass v => shape v + 1
theorem markInjective (x y : Mark A) : shape x = shape y ↔ x = y := by
  induction x generalizing y with
  | clear => cases y <;> simp [shape]
  | pass v ih => cases y <;> simp [shape,ih]
theorem phantomExact : Exact (fun x y : Mark A => shape x == shape y) := by
  intro x y; simp [markInjective]

#guard eqNest Nat.beq (.deeper (.item (1,2))) (.deeper (.item (1,2)))
#guard !(eqNest Nat.beq (.deeper (.item (1,2))) (.deeper (.item (1,3))))
#guard !(eqTurn Nat.beq (fun a b : String => a == b) (.flip (.here "A")) (.flip (.here "B")))
#guard shape (Mark.pass (.clear : Mark (Nat → Nat))) == 1
end RecStudy
