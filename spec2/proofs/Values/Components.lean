import Values.Layout

namespace Components
variable {R S V W : Type}

-- The view maps each representation to its specified abstract value.
def byView (view : R → V) : Setoid R where
  r x y := view x = view y
  iseqv := ⟨fun _ => rfl,fun h => h.symm,fun h k => h.trans k⟩

def Decides (d : Setoid R) (s : R → R → Bool) :=
  ∀ x y, s x y = true ↔ d.r x y

def pair (s : R → R → Bool) (t : S → S → Bool) (x y : R × S) :=
  s x.1 y.1 && t x.2 y.2

theorem product {a : R → V} {b : S → W} {s : R → R → Bool} {t : S → S → Bool}
    (hs : Decides (byView a) s) (ht : Decides (byView b) t) :
    Decides (byView (fun x : R × S => (a x.1,b x.2))) (pair s t) := by
  intro x y
  change (s x.1 y.1 && t x.2 y.2) = true ↔ (a x.1,b x.2) = (a y.1,b y.2)
  rw [Bool.and_eq_true,Prod.mk.injEq]
  exact and_congr (hs _ _) (ht _ _)

def sequence (s : R → R → Bool) : List R → List R → Bool
  | [], [] => true
  | x::xs, y::ys => s x y && sequence s xs ys
  | _, _ => false

theorem list {a : R → V} {s : R → R → Bool} (h : Decides (byView a) s) :
    Decides (byView (List.map a)) (sequence s) := by
  intro xs ys
  change sequence s xs ys = true ↔ xs.map a = ys.map a
  induction xs generalizing ys with
  | nil => cases ys <;> simp [sequence]
  | cons x xs ih =>
    cases ys with
    | nil => simp [sequence]
    | cons y ys =>
      simp only [sequence,Bool.and_eq_true,List.map_cons,List.cons.injEq,ih]
      exact and_congr (h x y) Iff.rfl

open Layout
def tree (s : R → R → Bool) (x y : Tree R) :=
  sequence s (entries x) (entries y)

def orderedView (a : R → V) (x : Tree R) := (entries x).map a

theorem collection {a : R → V} {s : R → R → Bool} (h : Decides (byView a) s) :
    Decides (byView (orderedView a)) (tree s) :=
  fun x y => list h (entries x) (entries y)

-- The input contract promises a fixed order and retained representatives.
-- No decidability assumption on the physical tree or on abstract V/W.
theorem mapComparison {a : R → V} {b : S → W} {s : R → R → Bool} {t : S → S → Bool}
    (hs : Decides (byView a) s) (ht : Decides (byView b) t) :
    Decides (byView (orderedView (fun x : R × S => (a x.1,b x.2)))) (tree (pair s t)) :=
  collection (product hs ht)

theorem rebalance {a : R → V} {s : R → R → Bool} (hs : Decides (byView a) s)
    (t : Tree R) : tree s t (rotate t) = true := by
  apply (collection hs _ _).mpr
  change orderedView a t = orderedView a (rotate t)
  rw [orderedView,orderedView,rotation]
end Components
