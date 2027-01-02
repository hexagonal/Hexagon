import Effects.Staged

namespace Dep.Fields
open Dep.Param Dep.Recur Dep.Values

-- A finite forest of solved type occurrences, encoded by pairing.
-- A nominal application includes the actuals, never a copy of its body.
-- Put a field declaration or projection in the forest at its own static site.
inductive Shape where
  | atom
  | pair (a b : Shape)
  | arrow (args result : Shape)
  | nominal (head : Nat) (args : Shape)

def count : Shape → Nat
  | .atom => 0
  | .pair a b => count a + count b
  | .arrow a b => (count a + count b) + 1
  | .nominal _ a => count a

-- Each position in the forest has exactly one address. The same ordinary
-- type appearing twice does not cause its arrow positions to coincide.
def Address : Shape → Type
  | .atom => Empty
  | .pair a b => Sum (Address a) (Address b)
  | .arrow a b => Option (Sum (Address a) (Address b))
  | .nominal _ a => Address a

def number : (s : Shape) → Address s → Fin (count s)
  | .atom, z => nomatch z
  | .pair a b, z => Sum.elim (fun i => Fin.castAdd (count b) (number a i))
      (fun i => Fin.natAdd (count a) (number b i)) z
  | .arrow a b, z => Option.elim z (0 : Fin (count a + count b + 1)) (Sum.elim
      (fun i => (Fin.castAdd (count b) (number a i)).succ)
      (fun i => (Fin.natAdd (count a) (number b i)).succ))
  | .nominal _ a, z => number a z

def decode : (s : Shape) → Fin (count s) → Address s
  | .atom, z => Fin.elim0 z
  | .pair a b, z => Param.pair (fun i => Sum.inl (decode a i))
      (fun i => Sum.inr (decode b i)) z
  | .arrow a b, z => Fin.cases (motive := fun _ => Option (Sum (Address a) (Address b)))
      none (fun j => some (Param.pair (fun i => Sum.inl (decode a i))
        (fun i => Sum.inr (decode b i)) j)) z
  | .nominal _ a, z => decode a z

theorem recovered (s : Shape) : ∀ z, decode s (number s z) = z := by
  induction s with
  | atom => intro z; exact Empty.elim z
  | pair a b ia ib =>
    intro z; change Sum (Address a) (Address b) at z
    rcases z with i|i
    · change Param.pair (fun j => Sum.inl (decode a j)) (fun j => Sum.inr (decode b j)) (Fin.castAdd (count b) (number a i)) = Sum.inl i
      rw [Param.left,ia]
    · change Param.pair (fun j => Sum.inl (decode a j)) (fun j => Sum.inr (decode b j)) (Fin.natAdd (count a) (number b i)) = Sum.inr i
      rw [Param.right,ib]
  | arrow a b ia ib =>
    intro z; change Option (Sum (Address a) (Address b)) at z
    rcases z with _|(_|_) <;> simp [number,decode,Sum.elim,Option.elim,Param.pair,Fin.addCases_left,Fin.addCases_right,ia,ib] <;> rfl
  | nominal h a ia => exact ia

theorem distinct (s : Shape) (x y : Address s) (e : number s x = number s y) : x = y := by
  rw [← recovered s x, e, recovered]

-- Finite bound on symbolic solving, regardless of how often references
-- are followed. This assumes the lowering respects the chosen sites.
theorem settles (s : Shape) {n b : Nat} (g : G n b (count s)) (extra : Nat) :
    iter (lifted g) (count s * (n + b + 1) + extra) = solve (lifted g) :=
  late _ _

-- Field next : (() ->! Unit) ->! Option(Step). The inner occurrence
-- is a reference to Step, even when there is a cycle in the type graph.
def stepField : Shape := .arrow (.arrow .atom .atom) (.nominal 0 (.nominal 1 .atom))
theorem stepCount : count stepField = 2 := rfl

-- At a broad receiver the member may be called on an independently
-- loud callback. A following promise must include quiet callers too.
def promises (g : G 1 0 1) := ∀ x, (Param.publish g 0 zero).run x → x 0
theorem handOff : ¬ promises (recurWith (.const true)) :=
  fun h => Bool.false_ne_true (h zero throughReceiver.2.1)
theorem keepCallback : promises (recurWith (.arg 0)) := by
  intro x
  cases h : x 0
  · have hx : x = zero := by
      funext i; have eq : i = 0 := Subsingleton.elim _ _
      rw [eq]; exact h
    rw [hx, throughReceiver.1]; simp
  · exact fun _ => rfl

end Dep.Fields
